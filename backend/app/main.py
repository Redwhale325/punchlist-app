import os
import shutil
import secrets
import io
import tempfile
from datetime import datetime, date
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from typing import List, Optional
from passlib.context import CryptContext
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.units import inch
from pdf2image import convert_from_path
from PIL import Image, ImageDraw

from app.database import Base, engine, get_db
from app.models.sheet import Sheet
from app.models.marker import Marker
from app.models.project import Project
from app.models.task import Task
from app.models.user import User
from app.models.project_member import ProjectMember

Base.metadata.create_all(bind=engine)
app = FastAPI()

os.makedirs("uploads", exist_ok=True)
os.makedirs("uploads/evidence", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5178",
        "http://localhost:5179",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
invite_codes = {}


# ---------- Auth ----------
class RegisterRequest(BaseModel):
    name: str
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


@app.post("/register")
def register(data: RegisterRequest, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == data.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    user = User(
        name=data.name,
        email=data.email,
        password_hash=pwd_context.hash(data.password),
        role="user",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"message": "Account created", "user_id": user.user_id}


@app.post("/login")
def login(data: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == data.email).first()
    if not user or not pwd_context.verify(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {
        "access_token": str(user.user_id),
        "user_id": user.user_id,
        "name": user.name,
        "role": user.role,
    }


def get_current_user(
    authorization: str = Header(None), db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = authorization.split(" ")[1]
    try:
        user_id = int(token)
    except ValueError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = db.query(User).filter(User.user_id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def require_admin(current_user: User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user


# ---------- Project membership / role helpers ----------
def get_project_role(user: User, project_id: int, db: Session) -> Optional[str]:
    if user.role == "admin":
        return "admin"
    member = (
        db.query(ProjectMember)
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == user.user_id,
        )
        .first()
    )
    return member.role if member else None


def require_project_member(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")
    return current_user, role


@app.get("/projects/{project_id}/my-role")
def my_project_role(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")
    return {
        "project_id": project_id,
        "role": role,
        "user_id": current_user.user_id,
    }


class AdminCreate(BaseModel):
    name: str
    email: str
    password: str


@app.post("/admin/create")
def create_admin_user(
    data: AdminCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    existing = db.query(User).filter(User.email == data.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    new_admin = User(
        name=data.name,
        email=data.email,
        password_hash=pwd_context.hash(data.password),
        role="admin",
    )
    db.add(new_admin)
    db.commit()
    db.refresh(new_admin)
    return {
        "user_id": new_admin.user_id,
        "name": new_admin.name,
        "email": new_admin.email,
        "role": new_admin.role,
    }


@app.get("/admin/users")
def list_users(
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    users = db.query(User).all()
    return [
        {"user_id": u.user_id, "name": u.name, "email": u.email, "role": u.role}
        for u in users
    ]


@app.put("/admin/users/{user_id}/role")
def update_user_role(
    user_id: int,
    role: str,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    user = db.query(User).filter(User.user_id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    user.role = role
    db.commit()
    return {"user_id": user.user_id, "name": user.name, "role": user.role}


# ---------- Invites ----------
class InviteCreate(BaseModel):
    role: str


@app.post("/projects/{project_id}/invite")
def create_invite(
    project_id: int,
    data: InviteCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Only admin/manager can invite")

    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    valid_roles = ["manager", "reviewer", "contractor", "subcontractor"]
    if data.role not in valid_roles:
        raise HTTPException(status_code=400, detail=f"Role must be one of: {valid_roles}")

    code = secrets.token_urlsafe(8)
    invite_codes[code] = {"project_id": project_id, "role": data.role}

    return {
        "invite_code": code,
        "invite_link": f"http://localhost:5173/join/{code}",
        "role": data.role,
        "project_id": project_id,
    }


@app.get("/invite/{code}")
def get_invite(code: str):
    if code not in invite_codes:
        raise HTTPException(status_code=404, detail="Invalid or expired invite code")
    return invite_codes[code]


@app.post("/invite/{code}/join")
def join_project(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if code not in invite_codes:
        raise HTTPException(status_code=404, detail="Invalid or expired invite code")

    invite = invite_codes[code]
    project_id = invite["project_id"]
    role = invite["role"]

    existing = (
        db.query(ProjectMember)
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == current_user.user_id,
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=400, detail="Already a member of this project")

    member = ProjectMember(
        project_id=project_id,
        user_id=current_user.user_id,
        role=role,
    )
    db.add(member)
    db.commit()
    del invite_codes[code]

    return {"message": "Joined project", "project_id": project_id, "role": role}


@app.get("/projects/{project_id}/members")
def list_members(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Only admin/manager can list members")

    members = db.query(ProjectMember).filter(ProjectMember.project_id == project_id).all()
    result = []
    for m in members:
        user = db.query(User).filter(User.user_id == m.user_id).first()
        result.append(
            {
                "id": m.id,
                "user_id": m.user_id,
                "name": user.name if user else "Unknown",
                "email": user.email if user else "",
                "role": m.role,
            }
        )
    return result


# ---------- Projects ----------
class ProjectCreate(BaseModel):
    project_name: str = Field(min_length=1)
    description: Optional[str] = None
    location: Optional[str] = None
    start_date: Optional[date] = None
    expected_end_date: Optional[date] = None
    status: Optional[str] = "Active"


@app.get("/")
def read_root():
    return {"status": "ok"}


@app.post("/projects", status_code=201)
def create_project(
    project: ProjectCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    project_name = project.project_name.strip()
    if not project_name:
        raise HTTPException(status_code=400, detail="Project name cannot be empty")
    new_project = Project(
        project_name=project_name,
        description=project.description,
        location=project.location,
        start_date=project.start_date,
        expected_end_date=project.expected_end_date,
        status=project.status or "Active",
    )
    db.add(new_project)
    db.commit()
    db.refresh(new_project)
    return {
        "project_id": new_project.project_id,
        "project_name": new_project.project_name,
    }


@app.get("/projects")
def list_projects(
    db: Session = Depends(get_db),
    authorization: str = Header(None),
):
    is_admin = False
    user_id = None
    if authorization and authorization.startswith("Bearer "):
        try:
            user_id = int(authorization.split(" ")[1])
            user = db.query(User).filter(User.user_id == user_id).first()
            if user and user.role == "admin":
                is_admin = True
        except ValueError:
            pass

    if is_admin:
        projects = db.query(Project).order_by(Project.project_id.desc()).all()
    else:
        if user_id:
            member_projects = (
                db.query(ProjectMember.project_id)
                .filter(ProjectMember.user_id == user_id)
                .all()
            )
            project_ids = [m.project_id for m in member_projects]
            projects = (
                db.query(Project)
                .filter(Project.project_id.in_(project_ids))
                .order_by(Project.project_id.desc())
                .all()
            )
        else:
            projects = []

    return [
        {
            "project_id": p.project_id,
            "project_name": p.project_name,
            "description": p.description,
            "location": p.location,
            "status": p.status,
        }
        for p in projects
    ]


@app.get("/projects/{project_id}")
def get_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")

    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return {
        "project_id": project.project_id,
        "project_name": project.project_name,
        "description": project.description,
        "location": project.location,
        "start_date": project.start_date,
        "expected_end_date": project.expected_end_date,
        "status": project.status,
    }


# ---------- PDF Report ----------
@app.get("/projects/{project_id}/report")
def generate_report(
    project_id: int,
    status: Optional[str] = None,
    type: Optional[str] = None,
    assigned_to: Optional[str] = None,
    photos: Optional[str] = None,
    auth=Depends(require_project_member),
    db: Session = Depends(get_db),
):
    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    query = db.query(Task).filter(Task.project_id == project_id)

    status_label = "All"
    if status and status.lower() not in ("all", ""):
        s = status.lower()
        if s == "open":
            query = query.filter(Task.status != "Closed")
            status_label = "Open (not completed)"
        elif s in ("completed", "closed"):
            query = query.filter(Task.status == "Closed")
            status_label = "Completed"
        else:
            query = query.filter(Task.status == status)
            status_label = status

    type_label = "All"
    if type and type.strip() and type.lower() != "all":
        query = query.filter(Task.type.ilike(f"%{type.strip()}%"))
        type_label = type.strip()

    assigned_label = "All"
    if assigned_to and assigned_to.strip() and assigned_to.lower() != "all":
        query = query.filter(Task.assigned_to.ilike(f"%{assigned_to.strip()}%"))
        assigned_label = assigned_to.strip()

    photos_label = "All"
    if photos and photos.lower() not in ("all", ""):
        p = photos.lower()
        if p == "before":
            query = query.filter(Task.before_image.isnot(None))
            photos_label = "Has before photo"
        elif p == "after":
            query = query.filter(Task.after_image.isnot(None))
            photos_label = "Has after photo"
        elif p == "both":
            query = query.filter(
                Task.before_image.isnot(None), Task.after_image.isnot(None)
            )
            photos_label = "Has both photos"
        elif p == "none":
            query = query.filter(
                Task.before_image.is_(None), Task.after_image.is_(None)
            )
            photos_label = "No photos"

    tasks = query.order_by(Task.task_number.asc()).all()

    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter

    c.setFont("Helvetica-Bold", 16)
    c.drawString(1 * inch, height - 1 * inch, project.project_name or "Project Report")
    c.setFont("Helvetica", 12)
    c.drawString(1 * inch, height - 1.3 * inch, project.location or "")
    c.drawString(
        1 * inch,
        height - 1.6 * inch,
        f"Task Report — {datetime.now().strftime('%b %d, %Y')}",
    )

    y = height - 2.2 * inch
    c.setFont("Helvetica-Bold", 11)
    c.drawString(1 * inch, y, "Filters Applied")
    c.setFont("Helvetica", 10)
    y -= 0.25 * inch
    c.drawString(1 * inch, y, f"Status: {status_label}")
    y -= 0.22 * inch
    c.drawString(1 * inch, y, f"Type: {type_label}")
    y -= 0.22 * inch
    c.drawString(1 * inch, y, f"Assigned to: {assigned_label}")
    y -= 0.22 * inch
    c.drawString(1 * inch, y, f"Photos: {photos_label}")
    y -= 0.22 * inch
    c.drawString(1 * inch, y, f"Tasks: {len(tasks)}")

    y -= 0.45 * inch
    c.setFont("Helvetica-Bold", 11)
    c.drawString(1 * inch, y, "Contents")
    c.setFont("Helvetica", 10)
    if not tasks:
        y -= 0.25 * inch
        c.drawString(1 * inch, y, "No tasks match these filters.")
    else:
        for t in tasks[:25]:
            y -= 0.22 * inch
            if y < 1 * inch:
                break
            c.drawString(1 * inch, y, f"#{t.task_number}  {t.title or 'Untitled'}")

    c.showPage()

    for t in tasks:
        c.setFont("Helvetica-Bold", 14)
        c.drawString(
            0.5 * inch, height - 0.7 * inch, f"#{t.task_number} {t.title or 'Untitled'}"
        )

        y = height - 1.2 * inch
        c.setFont("Helvetica-Bold", 10)
        c.drawString(0.5 * inch, y, "STATUS")
        c.setFont("Helvetica", 10)
        c.drawString(0.5 * inch, y - 0.2 * inch, t.status or "Open")

        y -= 0.55 * inch
        c.setFont("Helvetica-Bold", 10)
        c.drawString(0.5 * inch, y, "TYPE")
        c.setFont("Helvetica", 10)
        c.drawString(0.5 * inch, y - 0.2 * inch, t.type or "")

        y -= 0.55 * inch
        c.setFont("Helvetica-Bold", 10)
        c.drawString(0.5 * inch, y, "ASSIGNED TO")
        c.setFont("Helvetica", 10)
        c.drawString(0.5 * inch, y - 0.2 * inch, t.assigned_to or "Unassigned")

        y -= 0.55 * inch
        c.setFont("Helvetica-Bold", 10)
        c.drawString(0.5 * inch, y, "DESCRIPTION")
        c.setFont("Helvetica", 10)
        desc = (t.description or "")[:80]
        c.drawString(0.5 * inch, y - 0.2 * inch, desc)

        y -= 0.55 * inch
        c.setFont("Helvetica-Bold", 10)
        c.drawString(0.5 * inch, y, "LOCATION")
        c.setFont("Helvetica", 10)
        c.drawString(0.5 * inch, y - 0.2 * inch, t.room_or_location or "")

        y -= 0.55 * inch
        c.setFont("Helvetica-Bold", 10)
        c.drawString(0.5 * inch, y, "CREATED")
        c.setFont("Helvetica", 10)
        created = t.created_at.strftime("%b %d, %Y") if t.created_at else ""
        c.drawString(0.5 * inch, y - 0.2 * inch, created)

        marker = db.query(Marker).filter(Marker.task_id == t.id).first()
        sheet_image_path = None

        if marker:
            sheet = db.query(Sheet).filter(Sheet.id == marker.sheet_id).first()
            if sheet and sheet.pdf_path:
                pdf_full_path = os.path.join(".", sheet.pdf_path.lstrip("/"))
                if os.path.exists(pdf_full_path):
                    try:
                        images = convert_from_path(
                            pdf_full_path,
                            first_page=marker.page_number,
                            last_page=marker.page_number,
                            dpi=100,
                        )
                        if images:
                            img = images[0]
                            img_w, img_h = img.size
                            cx = int(marker.x_norm * img_w)
                            cy = int(marker.y_norm * img_h)
                            crop_size = 400
                            left = max(0, cx - crop_size // 2)
                            top = max(0, cy - crop_size // 2)
                            right = min(img_w, left + crop_size)
                            bottom = min(img_h, top + crop_size)
                            cropped = img.crop((left, top, right, bottom))

                            draw = ImageDraw.Draw(cropped)
                            pin_x = cx - left
                            pin_y = cy - top
                            r = 12
                            draw.ellipse(
                                [pin_x - r, pin_y - r, pin_x + r, pin_y + r],
                                fill="orange",
                                outline="white",
                                width=3,
                            )

                            tmp = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
                            cropped.save(tmp.name, "PNG")
                            sheet_image_path = tmp.name
                    except Exception as e:
                        print(f"Image error: {e}")

        if sheet_image_path and os.path.exists(sheet_image_path):
            c.drawImage(
                sheet_image_path,
                4.5 * inch,
                height - 3 * inch,
                width=3 * inch,
                height=2 * inch,
                preserveAspectRatio=True,
            )
            os.unlink(sheet_image_path)
        else:
            c.rect(4.5 * inch, height - 3 * inch, 3 * inch, 2 * inch)
            c.setFont("Helvetica", 9)
            c.drawCentredString(6 * inch, height - 2.1 * inch, "No sheet image")

        before_path = (
            os.path.join(".", t.before_image.lstrip("/")) if t.before_image else None
        )
        if before_path and os.path.exists(before_path):
            try:
                c.drawImage(
                    before_path,
                    4.5 * inch,
                    height - 5.5 * inch,
                    width=3 * inch,
                    height=2 * inch,
                    preserveAspectRatio=True,
                )
            except Exception:
                c.rect(4.5 * inch, height - 5.5 * inch, 3 * inch, 2 * inch)
                c.setFont("Helvetica", 9)
                c.drawCentredString(6 * inch, height - 4.6 * inch, "Before photo")
        else:
            c.rect(4.5 * inch, height - 5.5 * inch, 3 * inch, 2 * inch)
            c.setFont("Helvetica", 9)
            c.drawCentredString(6 * inch, height - 4.6 * inch, "Before photo")

        after_path = (
            os.path.join(".", t.after_image.lstrip("/")) if t.after_image else None
        )
        if after_path and os.path.exists(after_path):
            try:
                c.drawImage(
                    after_path,
                    4.5 * inch,
                    height - 8 * inch,
                    width=3 * inch,
                    height=2 * inch,
                    preserveAspectRatio=True,
                )
            except Exception:
                c.rect(4.5 * inch, height - 8 * inch, 3 * inch, 2 * inch)
                c.setFont("Helvetica", 9)
                c.drawCentredString(6 * inch, height - 7.1 * inch, "After photo")
        else:
            c.rect(4.5 * inch, height - 8 * inch, 3 * inch, 2 * inch)
            c.setFont("Helvetica", 9)
            c.drawCentredString(6 * inch, height - 7.1 * inch, "After photo")

        c.showPage()

    c.save()
    buffer.seek(0)

    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename=punchlist_{project_id}.pdf"
        },
    )


# ---------- Sheets ----------
class SheetOut(BaseModel):
    id: int
    name: str
    status: str
    open_items: int
    high_priority: int
    pdf_path: Optional[str] = None

    class Config:
        from_attributes = True


@app.get("/sheets", response_model=List[SheetOut])
def list_sheets(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "admin":
        return db.query(Sheet).order_by(Sheet.id.desc()).all()
    member_ids = [
        m.project_id
        for m in db.query(ProjectMember)
        .filter(ProjectMember.user_id == current_user.user_id)
        .all()
    ]
    return (
        db.query(Sheet)
        .filter(Sheet.project_id.in_(member_ids))
        .order_by(Sheet.id.desc())
        .all()
    )


@app.get("/projects/{project_id}/sheets", response_model=List[SheetOut])
def list_project_sheets(
    project_id: int,
    auth=Depends(require_project_member),
    db: Session = Depends(get_db),
):
    return (
        db.query(Sheet)
        .filter(Sheet.project_id == project_id)
        .order_by(Sheet.id.desc())
        .all()
    )


@app.post("/sheets", response_model=SheetOut)
async def create_sheet(
    name: str = Form(...),
    project_id: Optional[int] = Form(None),
    file: UploadFile = File(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if project_id is not None:
        role = get_project_role(current_user, project_id, db)
        if role is None:
            raise HTTPException(status_code=403, detail="Not a member of this project")
        if role not in ("admin", "manager"):
            raise HTTPException(
                status_code=403, detail="Only admin/manager can upload sheets"
            )
        project = db.query(Project).filter(Project.project_id == project_id).first()
        if not project:
            raise HTTPException(status_code=404, detail="Project not found")

    pdf_path = None
    if file and file.filename:
        filename = f"{name.replace(' ', '_').lower()}_{file.filename}"
        save_path = os.path.join("uploads", filename)
        with open(save_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        pdf_path = f"/uploads/{filename}"

    new_sheet = Sheet(name=name, pdf_path=pdf_path, project_id=project_id)
    db.add(new_sheet)
    db.commit()
    db.refresh(new_sheet)
    return new_sheet


@app.get("/sheets/unassigned", response_model=List[SheetOut])
def list_unassigned_sheets(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return (
        db.query(Sheet)
        .filter(Sheet.project_id.is_(None))
        .order_by(Sheet.id.desc())
        .all()
    )


@app.patch("/sheets/{sheet_id}/assign", response_model=SheetOut)
def assign_sheet_to_project(
    sheet_id: int,
    project_id: int = Form(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Only admin/manager can assign sheets")

    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    sheet.project_id = project_id
    db.commit()
    db.refresh(sheet)
    return sheet


@app.get("/sheets/{sheet_id}", response_model=SheetOut)
def get_sheet(
    sheet_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    if sheet.project_id is not None:
        role = get_project_role(current_user, sheet.project_id, db)
        if role is None:
            raise HTTPException(status_code=403, detail="Not a member of this project")
    return sheet


# ---------- Markers ----------
class MarkerCreate(BaseModel):
    page_number: int
    x_norm: float
    y_norm: float
    label: Optional[str] = None
    task_id: Optional[int] = None


class MarkerOut(BaseModel):
    id: int
    sheet_id: int
    page_number: int
    x_norm: float
    y_norm: float
    label: Optional[str] = None
    task_id: Optional[int] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class MarkerUpdate(BaseModel):
    task_id: Optional[int] = None


@app.get("/sheets/{sheet_id}/markers", response_model=List[MarkerOut])
def list_markers(
    sheet_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    if sheet.project_id is not None:
        role = get_project_role(current_user, sheet.project_id, db)
        if role is None:
            raise HTTPException(status_code=403, detail="Not a member of this project")
    return db.query(Marker).filter(Marker.sheet_id == sheet_id).all()


@app.post("/sheets/{sheet_id}/markers", response_model=MarkerOut)
def create_marker(
    sheet_id: int,
    marker: MarkerCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    if sheet.project_id is None:
        raise HTTPException(status_code=400, detail="Sheet not linked to a project")
    role = get_project_role(current_user, sheet.project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")
    if role not in ("admin", "manager", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to place markers")

    new_marker = Marker(
        sheet_id=sheet_id,
        page_number=marker.page_number,
        x_norm=marker.x_norm,
        y_norm=marker.y_norm,
        label=marker.label,
        task_id=marker.task_id,
    )
    db.add(new_marker)
    db.commit()
    db.refresh(new_marker)
    return new_marker


@app.patch("/markers/{marker_id}")
def update_marker(
    marker_id: int,
    data: MarkerUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    marker = db.query(Marker).filter(Marker.id == marker_id).first()
    if not marker:
        raise HTTPException(status_code=404, detail="Marker not found")
    sheet = db.query(Sheet).filter(Sheet.id == marker.sheet_id).first()
    if not sheet or sheet.project_id is None:
        raise HTTPException(status_code=400, detail="Invalid sheet")
    role = get_project_role(current_user, sheet.project_id, db)
    if role not in ("admin", "manager", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to update markers")
    if data.task_id is not None:
        marker.task_id = data.task_id
    db.commit()
    return {"status": "updated"}


@app.delete("/markers/{marker_id}")
def delete_marker(
    marker_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    marker = db.query(Marker).filter(Marker.id == marker_id).first()
    if not marker:
        raise HTTPException(status_code=404, detail="Marker not found")
    sheet = db.query(Sheet).filter(Sheet.id == marker.sheet_id).first()
    if not sheet or sheet.project_id is None:
        raise HTTPException(status_code=400, detail="Invalid sheet")
    role = get_project_role(current_user, sheet.project_id, db)
    if role not in ("admin", "manager"):
        raise HTTPException(
            status_code=403, detail="Only admin/manager can delete markers"
        )
    db.delete(marker)
    db.commit()
    return {"status": "deleted"}


# ---------- Tasks ----------
class TaskCreate(BaseModel):
    title: str
    description: Optional[str] = None
    type: Optional[str] = None
    room_or_location: Optional[str] = None
    sheet_id: Optional[int] = None
    created_by: Optional[str] = None
    assigned_to: Optional[str] = None


class TaskOut(BaseModel):
    id: int
    project_id: int
    task_number: int
    title: str
    description: Optional[str] = None
    status: str
    type: Optional[str] = None
    room_or_location: Optional[str] = None
    sheet_id: Optional[int] = None
    created_by: Optional[str] = None
    assigned_to: Optional[str] = None
    before_image: Optional[str] = None
    after_image: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


@app.get("/projects/{project_id}/tasks", response_model=List[TaskOut])
def list_project_tasks(
    project_id: int,
    auth=Depends(require_project_member),
    db: Session = Depends(get_db),
):
    return (
        db.query(Task)
        .filter(Task.project_id == project_id)
        .order_by(Task.task_number.desc())
        .all()
    )


@app.post("/projects/{project_id}/tasks", response_model=TaskOut, status_code=201)
def create_task(
    project_id: int,
    task: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")
    if role not in ("admin", "manager", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to create tasks")

    last = (
        db.query(Task)
        .filter(Task.project_id == project_id)
        .order_by(Task.task_number.desc())
        .first()
    )
    next_number = (last.task_number + 1) if last else 1
    new_task = Task(
        project_id=project_id,
        task_number=next_number,
        title=task.title,
        description=task.description,
        type=task.type,
        room_or_location=task.room_or_location,
        sheet_id=task.sheet_id,
        created_by=task.created_by or current_user.name,
        assigned_to=task.assigned_to,
        status="Open",
    )
    db.add(new_task)
    db.commit()
    db.refresh(new_task)
    return new_task


@app.patch("/tasks/{task_id}")
def update_task(
    task_id: int,
    status: Optional[str] = Form(None),
    assigned_to: Optional[str] = Form(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    role = get_project_role(current_user, task.project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")

    if assigned_to is not None:
        if role not in ("admin", "manager"):
            raise HTTPException(
                status_code=403, detail="Only admin/manager can assign tasks"
            )
        task.assigned_to = assigned_to.strip() or None

    if status is not None:
        if status == "Closed":
            if role not in ("admin", "manager", "reviewer"):
                raise HTTPException(
                    status_code=403,
                    detail="Only admin/manager/reviewer can close tasks",
                )
        elif status == "Ready for Review":
            if role not in ("admin", "manager", "contractor", "subcontractor"):
                raise HTTPException(
                    status_code=403, detail="Not allowed to mark Ready for Review"
                )
        elif role not in (
            "admin",
            "manager",
            "contractor",
            "subcontractor",
            "reviewer",
        ):
            raise HTTPException(status_code=403, detail="Not allowed to update status")
        task.status = status

    db.commit()
    db.refresh(task)
    return task


@app.delete("/tasks/{task_id}")
def delete_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role not in ("admin", "manager"):
        raise HTTPException(
            status_code=403, detail="Only admin/manager can delete tasks"
        )
    db.delete(task)
    db.commit()
    return {"status": "deleted"}


@app.post("/tasks/{task_id}/before-image")
async def upload_before_image(
    task_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role not in ("admin", "manager", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to upload photos")

    filename = f"task_{task_id}_before_{file.filename}"
    save_path = os.path.join("uploads/evidence", filename)
    with open(save_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    task.before_image = f"/uploads/evidence/{filename}"
    db.commit()
    db.refresh(task)
    return {"path": task.before_image}


@app.post("/tasks/{task_id}/after-image")
async def upload_after_image(
    task_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role not in ("admin", "manager", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to upload photos")

    filename = f"task_{task_id}_after_{file.filename}"
    save_path = os.path.join("uploads/evidence", filename)
    with open(save_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    task.after_image = f"/uploads/evidence/{filename}"
    db.commit()
    db.refresh(task)
    return {"path": task.after_image}


@app.get("/projects/{project_id}/punchlist")
def list_punchlist(
    project_id: int,
    auth=Depends(require_project_member),
    db: Session = Depends(get_db),
):
    tasks = (
        db.query(Task)
        .filter(Task.project_id == project_id)
        .order_by(Task.task_number.desc())
        .all()
    )
    result = []
    for t in tasks:
        marker = db.query(Marker).filter(Marker.task_id == t.id).first()
        sheet_name = None
        page_number = None
        if marker:
            sheet = db.query(Sheet).filter(Sheet.id == marker.sheet_id).first()
            sheet_name = sheet.name if sheet else None
            page_number = marker.page_number
        result.append(
            {
                "id": t.id,
                "task_number": t.task_number,
                "title": t.title,
                "description": t.description,
                "status": t.status,
                "type": t.type,
                "room_or_location": t.room_or_location,
                "sheet_id": t.sheet_id,
                "sheet_name": sheet_name,
                "page_number": page_number,
                "assigned_to": t.assigned_to,
                "before_image": t.before_image,
                "after_image": t.after_image,
                "created_at": t.created_at,
            }
        )
    return result