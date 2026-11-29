import os
import shutil
import secrets
import io
from datetime import datetime, date, timedelta
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from typing import List, Optional
from passlib.context import CryptContext
from jose import jwt, JWTError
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
from app.models.comment import Comment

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

SECRET_KEY = os.getenv("SECRET_KEY", "punchlist-dev-secret-change-in-production")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24


def create_access_token(user_id: int) -> str:
    expire = datetime.utcnow() + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
    return jwt.encode(
        {"sub": str(user_id), "exp": expire},
        SECRET_KEY,
        algorithm=ALGORITHM,
    )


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
    token = create_access_token(user.user_id)
    return {
        "access_token": token,
        "token_type": "bearer",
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
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload.get("sub"))
    except (JWTError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = db.query(User).filter(User.user_id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def require_admin(current_user: User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user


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


@app.get("/projects/{project_id}/assignees")
def list_assignees(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")

    members = (
        db.query(ProjectMember)
        .filter(ProjectMember.project_id == project_id)
        .filter(ProjectMember.role.in_(["contractor", "subcontractor", "manager"]))
        .all()
    )
    result = []
    for m in members:
        user = db.query(User).filter(User.user_id == m.user_id).first()
        if user:
            result.append(
                {
                    "user_id": user.user_id,
                    "name": user.name,
                    "email": user.email,
                    "role": m.role,
                }
            )
    return result


@app.delete("/projects/{project_id}/members/{user_id}")
def remove_member(
    project_id: int,
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Only admin/manager can remove members")

    member = (
        db.query(ProjectMember)
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id == user_id,
        )
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    db.delete(member)
    db.commit()
    return {"ok": True, "message": "Member removed"}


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

    member = ProjectMember(
        project_id=new_project.project_id,
        user_id=admin.user_id,
        role="manager",
    )
    db.add(member)
    db.commit()

    return {
        "project_id": new_project.project_id,
        "project_name": new_project.project_name,
    }


@app.get("/projects")
def list_projects(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role == "admin":
        projects = db.query(Project).order_by(Project.project_id.desc()).all()
    else:
        member_projects = (
            db.query(ProjectMember.project_id)
            .filter(ProjectMember.user_id == current_user.user_id)
            .all()
        )
        project_ids = [m.project_id for m in member_projects]
        projects = (
            db.query(Project)
            .filter(Project.project_id.in_(project_ids))
            .order_by(Project.project_id.desc())
            .all()
        )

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

    if status and status.lower() not in ("all", ""):
        s = status.lower()
        if s == "open":
            query = query.filter(Task.status != "Closed")
        elif s in ("completed", "closed"):
            query = query.filter(Task.status == "Closed")
        else:
            query = query.filter(Task.status == status)

    if type and type.strip() and type.lower() != "all":
        query = query.filter(Task.type.ilike(f"%{type.strip()}%"))

    if assigned_to and assigned_to.strip() and assigned_to.lower() != "all":
        query = query.filter(Task.assigned_to.ilike(f"%{assigned_to.strip()}%"))

    if photos and photos.lower() not in ("all", ""):
        p = photos.lower()
        if p == "before":
            query = query.filter(Task.before_image.isnot(None))
        elif p == "after":
            query = query.filter(Task.after_image.isnot(None))
        elif p == "both":
            query = query.filter(
                Task.before_image.isnot(None), Task.after_image.isnot(None)
            )
        elif p == "none":
            query = query.filter(
                Task.before_image.is_(None), Task.after_image.is_(None)
            )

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
    c.setFont("Helvetica", 10)
    c.drawString(1 * inch, height - 2.0 * inch, f"Tasks: {len(tasks)}")
    c.showPage()

    for t in tasks:
        c.setFont("Helvetica-Bold", 14)
        c.drawString(
            0.5 * inch, height - 0.7 * inch, f"#{t.task_number} {t.title or 'Untitled'}"
        )
        y = height - 1.2 * inch
        lines = [
            ("STATUS", t.status or "Open"),
            ("TYPE", t.type or ""),
            ("ASSIGNED TO", t.assigned_to or "Unassigned"),
            ("DESCRIPTION", (t.description or "")[:80]),
            ("LOCATION", t.room_or_location or ""),
            (
                "CLOSED BY",
                f"{t.closed_by or '—'} {t.closed_at.strftime('%b %d, %Y') if t.closed_at else ''}".strip(),
            ),
        ]
        for label, val in lines:
            c.setFont("Helvetica-Bold", 10)
            c.drawString(0.5 * inch, y, label)
            c.setFont("Helvetica", 10)
            c.drawString(0.5 * inch, y - 0.2 * inch, val)
            y -= 0.55 * inch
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


# ---------- Export marked-up drawing ----------
@app.get("/sheets/{sheet_id}/export-markup")
def export_marked_drawing(
    sheet_id: int,
    page: int = Query(1, ge=1),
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
    if not sheet.pdf_path:
        raise HTTPException(status_code=400, detail="Sheet has no PDF")

    rel = sheet.pdf_path.lstrip("/")
    pdf_file = rel if os.path.isfile(rel) else os.path.join("uploads", os.path.basename(rel))
    if not os.path.isfile(pdf_file):
        raise HTTPException(status_code=404, detail="PDF file missing on server")

    try:
        images = convert_from_path(pdf_file, first_page=page, last_page=page, dpi=150)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to render PDF: {e}")

    if not images:
        raise HTTPException(status_code=404, detail="Page not found in PDF")

    img = images[0].convert("RGBA")
    draw = ImageDraw.Draw(img)
    w, h = img.size

    markers = (
        db.query(Marker)
        .filter(Marker.sheet_id == sheet_id, Marker.page_number == page)
        .all()
    )

    for m in markers:
        x = m.x_norm * w
        y = m.y_norm * h
        r = max(12, int(min(w, h) * 0.012))
        draw.ellipse([x - r, y - r, x + r, y + r], outline=(220, 38, 38, 255), width=3)
        label = m.label or ""
        if m.task_id:
            task = db.query(Task).filter(Task.id == m.task_id).first()
            if task:
                label = f"#{task.task_number}"
        if label:
            draw.text((x + r + 4, y - r), label, fill=(220, 38, 38, 255))

    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="PNG")
    buf.seek(0)
    filename = f"sheet_{sheet_id}_page_{page}_markup.png"
    return StreamingResponse(
        buf,
        media_type="image/png",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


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
    closed_by: Optional[str] = None
    closed_at: Optional[datetime] = None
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


@app.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")
    return task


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
            task.status = "Closed"
            task.closed_by = current_user.name
            task.closed_at = datetime.utcnow()
        elif status == "Ready for Review":
            if role not in ("admin", "manager", "contractor", "subcontractor"):
                raise HTTPException(
                    status_code=403, detail="Not allowed to mark Ready for Review"
                )
            task.status = status
            task.closed_by = None
            task.closed_at = None
        else:
            if role not in (
                "admin",
                "manager",
                "contractor",
                "subcontractor",
                "reviewer",
            ):
                raise HTTPException(
                    status_code=403, detail="Not allowed to update status"
                )
            task.status = status
            if status != "Closed":
                task.closed_by = None
                task.closed_at = None

    db.commit()
    db.refresh(task)
    return {
        "id": task.id,
        "status": task.status,
        "assigned_to": task.assigned_to,
        "closed_by": task.closed_by,
        "closed_at": task.closed_at,
    }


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
    markers = db.query(Marker).filter(Marker.task_id == task_id).all()
    for m in markers:
        db.delete(m)
    db.query(Comment).filter(Comment.task_id == task_id).delete()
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


# ---------- Punch list with filters ----------
@app.get("/projects/{project_id}/punchlist")
def list_punchlist(
    project_id: int,
    status: Optional[str] = None,
    type: Optional[str] = None,
    assigned_to: Optional[str] = None,
    q: Optional[str] = None,
    auth=Depends(require_project_member),
    db: Session = Depends(get_db),
):
    query = db.query(Task).filter(Task.project_id == project_id)

    if status and status.lower() not in ("all", ""):
        s = status.lower()
        if s == "open":
            query = query.filter(Task.status != "Closed")
        elif s in ("closed", "completed"):
            query = query.filter(Task.status == "Closed")
        elif s == "ready for review":
            query = query.filter(Task.status == "Ready for Review")
        else:
            query = query.filter(Task.status == status)

    if type and type.strip() and type.lower() != "all":
        query = query.filter(Task.type.ilike(f"%{type.strip()}%"))

    if assigned_to and assigned_to.strip() and assigned_to.lower() != "all":
        query = query.filter(Task.assigned_to.ilike(f"%{assigned_to.strip()}%"))

    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            (Task.title.ilike(term))
            | (Task.description.ilike(term))
            | (Task.room_or_location.ilike(term))
        )

    tasks = query.order_by(Task.task_number.desc()).all()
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
                "closed_by": t.closed_by,
                "closed_at": t.closed_at,
                "created_at": t.created_at,
            }
        )
    return result


# ---------- Comments ----------
class CommentCreate(BaseModel):
    body: str


class CommentOut(BaseModel):
    id: int
    task_id: int
    user_id: int
    author_name: str
    body: str
    created_at: Optional[datetime] = None


@app.get("/tasks/{task_id}/comments", response_model=List[CommentOut])
def list_comments(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")

    comments = (
        db.query(Comment)
        .filter(Comment.task_id == task_id)
        .order_by(Comment.created_at.asc())
        .all()
    )
    result = []
    for c in comments:
        user = db.query(User).filter(User.user_id == c.user_id).first()
        result.append(
            CommentOut(
                id=c.id,
                task_id=c.task_id,
                user_id=c.user_id,
                author_name=user.name if user else "Unknown",
                body=c.body,
                created_at=c.created_at,
            )
        )
    return result


@app.post("/tasks/{task_id}/comments", response_model=CommentOut, status_code=201)
def create_comment(
    task_id: int,
    data: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")

    body = (data.body or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="Comment cannot be empty")

    comment = Comment(task_id=task_id, user_id=current_user.user_id, body=body)
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return CommentOut(
        id=comment.id,
        task_id=comment.task_id,
        user_id=comment.user_id,
        author_name=current_user.name,
        body=comment.body,
        created_at=comment.created_at,
    )


@app.delete("/comments/{comment_id}")
def delete_comment(
    comment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    comment = db.query(Comment).filter(Comment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    task = db.query(Task).filter(Task.id == comment.task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user, task.project_id, db)
    if role is None:
        raise HTTPException(status_code=403, detail="Not a member of this project")
    if comment.user_id != current_user.user_id and role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Not allowed to delete this comment")
    db.delete(comment)
    db.commit()
    return {"status": "deleted"}