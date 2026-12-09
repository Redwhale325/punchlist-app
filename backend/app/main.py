import os
import shutil
import secrets
import io
import json
import mimetypes
from datetime import datetime, date, timedelta
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, Response
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from typing import List, Optional
from passlib.context import CryptContext
from jose import jwt, JWTError
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from pdf2image import convert_from_bytes
from PIL import Image, ImageDraw

from app import storage
from app.database import Base, SessionLocal, engine, get_db
from app.models.sheet import Sheet
from app.models.marker import Marker
from app.models.project import Project
from app.models.task import Task
from app.models.task_assignment import TaskAssignment
from app.models.user import User
from app.models.project_member import ProjectMember
from app.models.comment import Comment
from app.models.invite import Invite

Base.metadata.create_all(bind=engine)
app = FastAPI()

os.makedirs("uploads/evidence", exist_ok=True)  # only used when S3_BUCKET isn't set

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in os.getenv("CORS_ORIGINS", "").split(",") if o],
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):\d+",
    allow_methods=["*"],
    allow_headers=["*"],
)

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

SECRET_KEY = os.getenv("SECRET_KEY", "punchlist-dev-secret-change-in-production")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24


def bootstrap_admin():
    email = os.getenv("ADMIN_EMAIL")
    password = os.getenv("ADMIN_PASSWORD")
    if not email or not password:
        return
    db = SessionLocal()
    try:
        if not db.query(User).filter(User.email == email).first():
            db.add(
                User(
                    name=os.getenv("ADMIN_NAME", "Admin"),
                    email=email,
                    password_hash=pwd_context.hash(password),
                    role="admin",
                )
            )
            db.commit()
    finally:
        db.close()


bootstrap_admin()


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
    db.add(Invite(code=code, project_id=project_id, role=data.role))
    db.commit()
    frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    return {
        "invite_code": code,
        "invite_link": f"{frontend_url}/join/{code}",
        "role": data.role,
        "project_id": project_id,
    }


@app.get("/invite/{code}")
def get_invite(code: str, db: Session = Depends(get_db)):
    invite = db.query(Invite).filter(Invite.code == code).first()
    if not invite:
        raise HTTPException(status_code=404, detail="Invalid or expired invite code")
    return {"project_id": invite.project_id, "role": invite.role}


@app.post("/invite/{code}/join")
def join_project(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    invite = db.query(Invite).filter(Invite.code == code).first()
    if not invite:
        raise HTTPException(status_code=404, detail="Invalid or expired invite code")

    project_id = invite.project_id
    role = invite.role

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
    db.delete(invite)
    db.commit()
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
        if user and user.role != "admin":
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


@app.get("/uploads/{key:path}")
def serve_upload(key: str):
    if ".." in key.split("/"):
        raise HTTPException(status_code=400, detail="Invalid path")
    data = storage.read(f"uploads/{key}")
    if data is None:
        raise HTTPException(status_code=404, detail="File not found")
    media_type = mimetypes.guess_type(key)[0] or "application/octet-stream"
    return Response(content=data, media_type=media_type)


@app.post("/projects", status_code=201)
def create_project(
    project: ProjectCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    project_name = project.project_name.strip()
    if not project_name:
        raise HTTPException(status_code=400, detail="Project name cannot be empty")
    
    # Validate project date range
    if ( project.start_date is not None and project.expected_end_date is not None and project.expected_end_date < project.start_date ):
        raise HTTPException(
            status_code=400,
            detail="Expected end date cannot be earlier than the start date",
            )
    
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


# ---------- PDF Report helpers ----------
def _load_upload_bytes(url_path: Optional[str], cache: Optional[dict] = None):
    """Fetch a stored file ('/uploads/...') as bytes, or None if missing."""
    if not url_path:
        return None
    if cache is not None and url_path in cache:
        return cache[url_path]

    key = url_path.strip().lstrip("/")
    data = storage.read(key)
    if data is None:
        cleaned = (
            url_path.replace("\u202f", " ")
            .replace("\xa0", " ")
            .replace("\u2009", " ")
            .strip()
            .lstrip("/")
        )
        if cleaned != key:
            data = storage.read(cleaned)
    if data is None:
        print(f"[report] file not found for: {url_path!r}")

    if cache is not None:
        cache[url_path] = data
    return data


def _image_reader(data: Optional[bytes]):
    if not data:
        return None
    try:
        return ImageReader(io.BytesIO(data))
    except Exception as e:
        print(f"[report] unreadable image: {e}")
        return None


def _marker_zoom_image(
    sheet: Sheet, marker: Marker, task_number: int, pad: float = 0.12, cache=None
):
    """
    Render the sheet page, crop a zoomed region around the marker,
    draw a red pin, return a ReportLab ImageReader (or None on failure).
    """
    pdf_bytes = _load_upload_bytes(sheet.pdf_path, cache)
    if not pdf_bytes:
        print(f"[report] sheet PDF missing: {sheet.pdf_path}")
        return None

    page = marker.page_number or 1
    try:
        images = convert_from_bytes(
            pdf_bytes, first_page=page, last_page=page, dpi=150
        )
    except Exception as e:
        print(f"[report] pdf2image failed: {e}")
        return None

    if not images:
        return None

    img = images[0].convert("RGB")
    w, h = img.size
    cx = float(marker.x_norm) * w
    cy = float(marker.y_norm) * h

    half_w = max(80, int(w * pad))
    half_h = max(80, int(h * pad))
    left = max(0, int(cx - half_w))
    top = max(0, int(cy - half_h))
    right = min(w, int(cx + half_w))
    bottom = min(h, int(cy + half_h))
    crop = img.crop((left, top, right, bottom))

    draw = ImageDraw.Draw(crop)
    lx = cx - left
    ly = cy - top
    r = max(10, int(min(crop.size) * 0.04))
    draw.ellipse(
        [lx - r, ly - r, lx + r, ly + r],
        outline=(220, 38, 38),
        width=4,
    )
    draw.ellipse(
        [lx - 3, ly - 3, lx + 3, ly + 3],
        fill=(220, 38, 38),
    )
    label = f"#{task_number}"
    draw.text((lx + r + 6, ly - r - 2), label, fill=(220, 38, 38))

    buf = io.BytesIO()
    crop.save(buf, format="PNG")
    buf.seek(0)
    return ImageReader(buf)

def wrap_report_text(pdf, text, max_width, font="Helvetica", size=10):
    lines = []

    for paragraph in str(text or "").split("\n"):
        line = ""

        for char in paragraph:
            candidate = line + char

            if line and pdf.stringWidth(
                candidate, font, size
            ) > max_width:

                split_at = line.rfind(" ")

                if split_at > 0:
                    lines.append(line[:split_at])
                    line = line[split_at + 1:] + char
                else:
                    lines.append(line)
                    line = char
            else:
                line = candidate

        lines.append(line)

    return lines

def draw_report_comments(pdf, task, db, width, height, margin):
    comments = (
        db.query(Comment)
        .filter(Comment.task_id == task.id)
        .order_by(Comment.created_at.asc(), Comment.id.asc())
        .all()
    )

    if not comments:
        return

    def start_comment_page(continued=False):
        pdf.setFillColorRGB(0, 0, 0)
        pdf.setFont("Helvetica-Bold", 14)

        heading = f"Task #{task.task_number} - Comments"

        if continued:
            heading += " (continued)"

        pdf.drawString(
            margin,
            height - margin,
            heading
        )

        pdf.setStrokeColorRGB(0.8, 0.8, 0.8)

        pdf.line(
            margin,
            height - margin - 10,
            width - margin,
            height - margin - 10
        )

        pdf.setStrokeColorRGB(0, 0, 0)

        return height - margin - 35

    y = start_comment_page()

    for comment in comments:
        author = db.query(User).filter(
            User.user_id == comment.user_id
        ).first()

        author_name = author.name if author else "Unknown"

        timestamp = (
            comment.created_at.strftime("%b %d, %Y - %I:%M %p")
            if comment.created_at
            else "Date unavailable"
        )

        if y < margin + 65:
            pdf.showPage()
            y = start_comment_page(continued=True)

        pdf.setFont("Helvetica-Bold", 10)

        for line in wrap_report_text(
            pdf,
            author_name,
            width - 2 * margin,
            "Helvetica-Bold",
            10
        ):
            if y < margin + 15:
                pdf.showPage()
                y = start_comment_page(continued=True)
                pdf.setFont("Helvetica-Bold", 10)

            pdf.drawString(margin, y, line)
            y -= 14

        if y < margin + 30:
            pdf.showPage()
            y = start_comment_page(continued=True)

        pdf.setFont("Helvetica", 9)
        pdf.setFillColorRGB(0.4, 0.4, 0.4)
        pdf.drawString(margin, y, timestamp)
        pdf.setFillColorRGB(0, 0, 0)

        y -= 18

        lines = wrap_report_text(
            pdf,
            comment.body,
            width - 2 * margin,
            "Helvetica",
            10
        )

        pdf.setFont("Helvetica", 10)

        for line in lines:
            if y < margin + 15:
                pdf.showPage()
                y = start_comment_page(continued=True)
                pdf.setFont("Helvetica", 10)

            pdf.drawString(margin, y, line)
            y -= 14

        y -= 16

    pdf.showPage()
    
@app.get("/projects/{project_id}/report")
def generate_report(
    project_id: int,
    status: Optional[str] = None,
    type: Optional[str] = None,
    assigned_to: Optional[str] = None,
    assignee_id: Optional[int] = None,
    sheet_id: Optional[int] = None,
    photos: Optional[str] = None,
    q: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    
    role = get_project_role(current_user, project_id, db)
    
    if role not in (
        "admin",
        "manager",
        "reviewer",
        "contractor",
        "subcontractor"
    ):
        raise HTTPException(
            status_code=403,
            detail="You are not allowed to download this report."
        )

    project = db.query(Project).filter(
        Project.project_id == project_id
    ).first()

    if not project:
        raise HTTPException(
            status_code=404,
            detail="Project not found"
        )

    query = db.query(Task).filter(
        Task.project_id == project_id
    )

    # Restrict subcontractors to their assigned tasks
    if role == "subcontractor":
        query = query.filter(
            Task.id.in_(
                get_assigned_task_ids(current_user.user_id, db)
            )
        )

    # Drawing filter
    if sheet_id is not None:
        query = query.filter(Task.sheet_id == sheet_id)

    # Status filter
    if status and status.strip().lower() != "all":
        status_map = {
            "open": "Open",
            "ready for review": "Ready for Review",
            "closed": "Closed",
            "completed": "Closed"
        }

        normalized_status = status.strip().lower()

        if normalized_status:
            if normalized_status not in status_map:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid report status filter."
                )

            query = query.filter(
                Task.status == status_map[normalized_status]
            )

    # Task type filter
    if type and type.strip() and type.strip().lower() != "all":
        query = query.filter(
            Task.type.ilike(f"%{type.strip()}%")
        )

    # Multiple-assignee filter
    if assignee_id is not None:
        query = query.filter(
            Task.id.in_(
                get_assigned_task_ids(assignee_id, db)
            )
        )

    elif assigned_to and assigned_to.strip() and assigned_to.strip().lower() != "all":
        query = query.filter(
            Task.assigned_to.ilike(
                f"%{assigned_to.strip()}%"
            )
        )

    # Search filter
    if q and q.strip():
        term = f"%{q.strip()}%"

        query = query.filter(
            Task.title.ilike(term)
            | Task.description.ilike(term)
            | Task.room_or_location.ilike(term)
        )

    # Task creation date filters
    if start_date and end_date and end_date < start_date:
        raise HTTPException(
            status_code=400,
            detail="End date cannot be before start date."
        )

    if start_date:
        query = query.filter(
            Task.created_at >= datetime.combine(
                start_date,
                datetime.min.time()
            )
        )

    if end_date:
        query = query.filter(
            Task.created_at < datetime.combine(
                end_date + timedelta(days=1),
                datetime.min.time()
            )
        )

    # Photo filter
    if photos and photos.strip().lower() not in ("all", ""):
        p = photos.strip().lower()

        if p == "before":
            query = query.filter(
                Task.before_image.isnot(None)
            )

        elif p == "after":
            query = query.filter(
                Task.after_image.isnot(None)
            )

        elif p == "both":
            query = query.filter(
                Task.before_image.isnot(None),
                Task.after_image.isnot(None)
            )

        elif p == "none":
            query = query.filter(
                Task.before_image.is_(None),
                Task.after_image.is_(None)
            )

        else:
            raise HTTPException(
                status_code=400,
                detail="Invalid photo filter."
            )

    tasks = query.order_by(Task.task_number.asc()).all()

    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter
    margin = 0.6 * inch

    # ── Cover ──────────────────────────────────────────────
    c.setFont("Helvetica-Bold", 22)
    c.drawString(margin, height - 1.2 * inch, project.project_name or "Project Report")
    c.setStrokeColorRGB(0.15, 0.35, 0.65)
    c.setLineWidth(2)
    c.line(margin, height - 1.35 * inch, width - margin, height - 1.35 * inch)
    c.setStrokeColorRGB(0, 0, 0)
    c.setLineWidth(1)

    c.setFont("Helvetica", 12)
    y = height - 1.7 * inch
    if project.location:
        c.drawString(margin, y, project.location)
        y -= 0.28 * inch
    c.drawString(margin, y, f"Task Report — {datetime.now().strftime('%b %d, %Y')}")
    y -= 0.28 * inch
    c.setFont("Helvetica-Bold", 11)
    c.drawString(margin, y, f"{len(tasks)} task{'s' if len(tasks) != 1 else ''}")
    c.showPage()

    # ── Task pages ─────────────────────────────────────────
    pdf_cache = {}
    for t in tasks:
        # Header
        c.setFont("Helvetica-Bold", 16)
        title = f"#{t.task_number}  {t.title or 'Untitled'}"
        c.drawString(margin, height - 0.65 * inch, title[:70])

        status_text = t.status or "Open"
        c.setFont("Helvetica-Bold", 11)
        sw = c.stringWidth(status_text, "Helvetica-Bold", 11)
        c.drawString(width - margin - sw, height - 0.65 * inch, status_text)

        c.setStrokeColorRGB(0.8, 0.8, 0.8)
        c.line(margin, height - 0.78 * inch, width - margin, height - 0.78 * inch)
        c.setStrokeColorRGB(0, 0, 0)

        # 2-column metadata
        left_x = margin
        right_x = width / 2 + 0.1 * inch
        row_h = 0.32 * inch
        y = height - 1.05 * inch

        def meta_row(y, left_label, left_val, right_label, right_val):
            c.setFont("Helvetica-Bold", 8)
            c.setFillColorRGB(0.4, 0.4, 0.4)
            c.drawString(left_x, y, left_label)
            if right_label:
                c.drawString(right_x, y, right_label)
            c.setFillColorRGB(0, 0, 0)
            c.setFont("Helvetica", 10)
            c.drawString(left_x, y - 0.14 * inch, str(left_val or "—")[:40])
            if right_label:
                c.drawString(right_x, y - 0.14 * inch, str(right_val or "—")[:40])
            return y - row_h

        y = meta_row(y, "STATUS", t.status or "Open", "TYPE", t.type)
        y = meta_row(
            y,
            "ASSIGNED TO",
            t.assigned_to or "Unassigned",
            "LOCATION",
            t.room_or_location,
        )
        closed = (
            f"{t.closed_by} {t.closed_at.strftime('%b %d, %Y')}"
            if t.closed_by and t.closed_at
            else (t.closed_by or "—")
        )
        y = meta_row(y, "CLOSED BY", closed, "", "")

        c.setFont("Helvetica-Bold", 8)
        c.setFillColorRGB(0.4, 0.4, 0.4)
        c.drawString(left_x, y, "DESCRIPTION")
        c.setFillColorRGB(0, 0, 0)
        c.setFont("Helvetica", 10)
        desc = (t.description or "—")[:160]
        c.drawString(left_x, y - 0.14 * inch, desc)
        y -= 0.4 * inch

        # Drawing zoom (middle band)
        draw_bottom = 3.0 * inch
        marker = db.query(Marker).filter(Marker.task_id == t.id).first()
        if marker:
            sheet = db.query(Sheet).filter(Sheet.id == marker.sheet_id).first()
            if sheet and sheet.pdf_path:
                try:
                    zoom = _marker_zoom_image(sheet, marker, t.task_number, pad=0.12, cache=pdf_cache)
                    if zoom:
                        c.setFont("Helvetica-Bold", 8)
                        c.setFillColorRGB(0.4, 0.4, 0.4)
                        c.drawString(margin, y, "ON DRAWING")
                        c.setFillColorRGB(0, 0, 0)
                        zoom_top = y - 0.12 * inch
                        zoom_h = max(1.5 * inch, zoom_top - draw_bottom - 0.15 * inch)
                        zoom_w = width - 2 * margin
                        c.drawImage(
                            zoom,
                            margin,
                            zoom_top - zoom_h,
                            width=zoom_w,
                            height=zoom_h,
                            preserveAspectRatio=True,
                            anchor="n",
                        )
                    else:
                        c.setFont("Helvetica", 8)
                        c.drawString(margin, y, "(Could not render drawing zoom)")
                except Exception as e:
                    print(f"[report] marker zoom failed task {t.id}: {e}")
                    c.setFont("Helvetica", 8)
                    c.drawString(margin, y, "(Drawing zoom failed)")
            else:
                c.setFont("Helvetica", 8)
                c.drawString(margin, y, "(No drawing file)")
        else:
            c.setFont("Helvetica", 8)
            c.setFillColorRGB(0.5, 0.5, 0.5)
            c.drawString(margin, y, "No marker linked to this task")
            c.setFillColorRGB(0, 0, 0)

        # Before / After fixed at bottom
        img_w = 3.4 * inch
        img_h = 2.3 * inch
        img_y = 0.45 * inch
        gap = 0.25 * inch

        before_path = _image_reader(_load_upload_bytes(t.before_image))
        after_path = _image_reader(_load_upload_bytes(t.after_image))

        if before_path or after_path or t.before_image or t.after_image:
            c.setStrokeColorRGB(0.85, 0.85, 0.85)
            c.line(
                margin,
                img_y + img_h + 0.28 * inch,
                width - margin,
                img_y + img_h + 0.28 * inch,
            )
            c.setStrokeColorRGB(0, 0, 0)

        if before_path:
            try:
                c.setFont("Helvetica-Bold", 8)
                c.setFillColorRGB(0.4, 0.4, 0.4)
                c.drawString(margin, img_y + img_h + 0.1 * inch, "BEFORE")
                c.setFillColorRGB(0, 0, 0)
                c.drawImage(
                    before_path,
                    margin,
                    img_y,
                    width=img_w,
                    height=img_h,
                    preserveAspectRatio=True,
                    anchor="sw",
                )
            except Exception as e:
                print(f"before failed {t.id}: {e}")
                c.setFont("Helvetica", 8)
                c.drawString(margin, img_y, "(Before failed)")
        elif t.before_image:
            c.setFont("Helvetica", 8)
            c.drawString(margin, img_y + img_h, "(Before missing on disk)")

        if after_path:
            try:
                ax = margin + img_w + gap
                c.setFont("Helvetica-Bold", 8)
                c.setFillColorRGB(0.4, 0.4, 0.4)
                c.drawString(ax, img_y + img_h + 0.1 * inch, "AFTER")
                c.setFillColorRGB(0, 0, 0)
                c.drawImage(
                    after_path,
                    ax,
                    img_y,
                    width=img_w,
                    height=img_h,
                    preserveAspectRatio=True,
                    anchor="sw",
                )
            except Exception as e:
                print(f"after failed {t.id}: {e}")
                c.setFont("Helvetica", 8)
                c.drawString(margin + img_w + gap, img_y, "(After failed)")
        elif t.after_image:
            c.setFont("Helvetica", 8)
            c.drawString(
                margin + img_w + gap, img_y + img_h, "(After missing on disk)"
            )

        c.showPage()
        draw_report_comments(
            c,
            t,
            db,
            width,
            height,
            margin
        )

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

        # Validate the file extension
        if not file.filename.lower().endswith(".pdf"):
            raise HTTPException( status_code=400, detail="Only PDF files are allowed for drawing sheets.",)

        # Check the PDF file signature
        header = await file.read(5)
        await file.seek(0)
        if header != b"%PDF-":
            raise HTTPException(status_code=400, detail="The uploaded file is not a valid PDF.",)
        
        filename = f"{name.replace(' ', '_').lower()}_{file.filename}"
        storage.save(file.file, f"uploads/{filename}", "application/pdf")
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

    pdf_bytes = _load_upload_bytes(sheet.pdf_path)
    if not pdf_bytes:
        raise HTTPException(status_code=404, detail="PDF file missing on server")

    try:
        images = convert_from_bytes(pdf_bytes, first_page=page, last_page=page, dpi=150)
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
def validate_marker_task(
    task_id: int,
    sheet: Sheet,
    current_user: User,
    role: str,
    db: Session,
    marker_id: Optional[int] = None,
):
    task = (
        db.query(Task)
        .filter(Task.id == task_id)
        .with_for_update()
        .first()
    )

    if not task:
        raise HTTPException(
            status_code=404,
            detail="Task not found"
        )

    if task.project_id != sheet.project_id or task.sheet_id != sheet.id:
        raise HTTPException(
            status_code=400,
            detail="Task does not belong to this drawing."
        )

    if role == "contractor" and task.created_by_user_id != current_user.user_id:
        raise HTTPException(
            status_code=403,
            detail="You can only place markers for tasks you created."
        )

    query = db.query(Marker).filter(Marker.task_id == task_id)

    if marker_id is not None:
        query = query.filter(Marker.id != marker_id)

    if query.first():
        raise HTTPException(
            status_code=409,
            detail="This task already has a marker."
        )

    return task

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
    created_by_user_id: Optional[int] = None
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
    sheet = db.query(Sheet).filter(
        Sheet.id == sheet_id
    ).first()

    if not sheet:
        raise HTTPException(
            status_code=404,
            detail="Sheet not found"
        )

    if sheet.project_id is None:
        raise HTTPException(
            status_code=400,
            detail="Sheet not linked to a project"
        )

    role = get_project_role(
        current_user,
        sheet.project_id,
        db
    )

    if role is None:
        raise HTTPException(
            status_code=403,
            detail="Not a member of this project"
        )

    query = db.query(Marker).filter(
        Marker.sheet_id == sheet_id
    )

    if role == "subcontractor":
        query = query.filter(
            Marker.task_id.in_(
                get_assigned_task_ids(current_user.user_id, db)
            )
        )

    return query.all()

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
    if role not in ("admin", "manager", "reviewer", "contractor"):
        raise HTTPException(status_code=403,detail="Not allowed to place markers")
    
    if marker.page_number < 1:
        raise HTTPException(status_code=400, detail="Invalid page number.")
    
    if not (0 <= marker.x_norm <= 1 and 0 <= marker.y_norm <= 1):
        raise HTTPException(status_code=400,detail="Invalid marker coordinates.")
    
    if marker.task_id is not None:
        validate_marker_task(
            marker.task_id,
            sheet,
            current_user,
            role,
            db
        )

    new_marker = Marker(
        sheet_id=sheet_id,
        page_number=marker.page_number,
        x_norm=marker.x_norm,
        y_norm=marker.y_norm,
        label=marker.label,
        task_id=marker.task_id,
        created_by_user_id=current_user.user_id,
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
    
    if role not in ("admin", "manager", "reviewer", "contractor"):
        raise HTTPException(status_code=403, detail="Not allowed to update markers")
    if role in ("reviewer", "contractor"):
        if marker.created_by_user_id != current_user.user_id:
            raise HTTPException(
                status_code=403,
                detail="You can only update markers you created."
            )
    if data.task_id is not None:
        if marker.task_id is not None and marker.task_id != data.task_id:
            raise HTTPException(status_code=400, detail="This marker is already linked to another task.")
        
        validate_marker_task(
            data.task_id,
            sheet,
            current_user,
            role,
            db,
            marker_id=marker.id
        )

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
        if (
            role not in ("reviewer", "contractor")
            or marker.created_by_user_id != current_user.user_id
        ):
            raise HTTPException(
                status_code=403,
                detail="You can only delete markers you created."
            )
    db.delete(marker)
    db.commit()
    return {"status": "deleted"}


# ---------- Tasks ----------
def validate_task_assignees(
    project_id: int,
    user_ids: List[int],
    db: Session
):
    # Remove duplicate user IDs
    unique_ids = list(dict.fromkeys(user_ids))

    if not unique_ids:
        return []

    members = (
        db.query(ProjectMember)
        .join(User, User.user_id == ProjectMember.user_id)
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.user_id.in_(unique_ids),
            ProjectMember.role.in_(
                ["contractor", "subcontractor", "manager"]
            ),
            User.role != "admin"
        )
        .all()
    )

    valid_ids = {member.user_id for member in members}

    if any(user_id not in valid_ids for user_id in unique_ids):
        raise HTTPException(
            status_code=400,
            detail="One or more selected users are not eligible assignees for this project."
        )

    return unique_ids

def get_task_assignees(task_id: int, db: Session):
    rows = (
        db.query(User)
        .join(
            TaskAssignment,
            TaskAssignment.user_id == User.user_id
        )
        .filter(TaskAssignment.task_id == task_id)
        .order_by(User.name, User.user_id)
        .all()
    )

    return [
        {
            "user_id": user.user_id,
            "name": user.name
        }
        for user in rows
    ]
    
def replace_task_assignments(
    task: Task,
    user_ids: List[int],
    db: Session
):
    valid_ids = validate_task_assignees(
        task.project_id,
        user_ids,
        db
    )

    db.query(TaskAssignment).filter(
        TaskAssignment.task_id == task.id
    ).delete(synchronize_session=False)

    for user_id in valid_ids:
        db.add(
            TaskAssignment(
                task_id=task.id,
                user_id=user_id
            )
        )

    # Temporarily maintain the existing assigned_to field
    users = (
        db.query(User)
        .filter(User.user_id.in_(valid_ids))
        .order_by(User.name, User.user_id)
        .all()
    ) if valid_ids else []

    task.assigned_to = (
        ", ".join(user.name for user in users)
        if users else None
    )

    db.flush()

def resolve_legacy_assignee(
    project_id: int,
    assigned_to: Optional[str],
    db: Session
):
    if not assigned_to or not assigned_to.strip():
        return []

    users = (
        db.query(User)
        .join(
            ProjectMember,
            ProjectMember.user_id == User.user_id
        )
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.role.in_(
                ["contractor", "subcontractor", "manager"]
            ),
            User.name == assigned_to.strip(),
            User.role != "admin"
        )
        .all()
    )

    if len(users) != 1:
        raise HTTPException(
            status_code=400,
            detail="Unable to uniquely identify the selected assignee."
        )

    return [users[0].user_id]

def get_assigned_task_ids(user_id: int, db: Session):
    return db.query(TaskAssignment.task_id).filter(
        TaskAssignment.user_id == user_id
    )


def is_task_assigned_to_user(
    task_id: int,
    user_id: int,
    db: Session
) -> bool:
    return db.query(TaskAssignment).filter(
        TaskAssignment.task_id == task_id,
        TaskAssignment.user_id == user_id
    ).first() is not None


def require_task_visibility(
    task: Task,
    current_user: User,
    role: str,
    db: Session
):
    if role is None:
        raise HTTPException(
            status_code=403,
            detail="Not a member of this project"
        )

    if role == "subcontractor":
        if not is_task_assigned_to_user(
            task.id,
            current_user.user_id,
            db
        ):
            raise HTTPException(
                status_code=403,
                detail="You can only access tasks assigned to you."
            )
            
def can_manage_task_assignments(
    task: Task,
    current_user: User,
    role: str,
    db: Session
) -> bool:
    if role in ("admin", "manager"):
        return True

    if role != "contractor":
        return False

    if task.created_by_user_id == current_user.user_id:
        return True

    return db.query(TaskAssignment).filter(
        TaskAssignment.task_id == task.id,
        TaskAssignment.user_id == current_user.user_id
    ).first() is not None


def get_contractor_assignable_ids(
    project_id: int,
    current_user: User,
    db: Session
):
    members = (
        db.query(ProjectMember)
        .join(User, User.user_id == ProjectMember.user_id)
        .filter(
            ProjectMember.project_id == project_id,
            ProjectMember.role.in_(
                ["contractor", "subcontractor"]
            ),
            User.role != "admin"
        )
        .all()
    )

    return {
        member.user_id
        for member in members
        if member.role == "subcontractor"
        or member.user_id == current_user.user_id
    }


def validate_contractor_assignment_changes(
    project_id: int,
    selected_ids: List[int],
    current_user: User,
    db: Session,
    task_id: Optional[int] = None
):
    allowed_ids = get_contractor_assignable_ids(
        project_id,
        current_user,
        db
    )

    existing_ids = set()

    if task_id is not None:
        existing_ids = {
            assignment.user_id
            for assignment in db.query(TaskAssignment).filter(
                TaskAssignment.task_id == task_id
            ).all()
        }

    requested_ids = set(selected_ids)

    added_ids = requested_ids - existing_ids
    removed_ids = existing_ids - requested_ids

    if not added_ids.issubset(allowed_ids):
        raise HTTPException(
            status_code=403,
            detail=(
                "Contractors can only assign tasks "
                "to themselves and subcontractors."
            )
        )

    if not removed_ids.issubset(allowed_ids):
        raise HTTPException(
            status_code=403,
            detail=(
                "You cannot remove protected "
                "task assignees."
            )
        )
        
def can_edit_task_details(task: Task, current_user: User, role: str) -> bool:
    if role in ("admin", "manager", "reviewer"):
        return True

    if role == "contractor":
        return task.created_by_user_id == current_user.user_id

    return False

class TaskCreate(BaseModel):
    title: str
    description: Optional[str] = None
    type: Optional[str] = None
    room_or_location: Optional[str] = None
    sheet_id: Optional[int] = None
    # created_by: Optional[str] = None
    assigned_to: Optional[str] = None
    assignee_ids: Optional[List[int]] = None
    
class TaskDetailsUpdate(BaseModel):
    title: str
    description: Optional[str] = None
    type: Optional[str] = None
    room_or_location: str
    
class TaskAssigneeOut(BaseModel):
    user_id: int
    name: str
    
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
    created_by_user_id: Optional[int] = None
    can_edit_details: bool = False
    has_marker: bool = False
    can_manage_assignments: bool = False
    assignable_user_ids: List[int] = Field(default_factory=list)
    assigned_to: Optional[str] = None
    assignees: List[TaskAssigneeOut] = Field(default_factory=list)
    before_image: Optional[str] = None
    after_image: Optional[str] = None
    closed_by: Optional[str] = None
    closed_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True
        
def build_task_response(
    task: Task,
    current_user: User,
    role: str,
    db: Session
):
    return TaskOut.model_validate(task).model_copy(
        update={
            "has_marker": db.query(Marker).filter(
                Marker.task_id == task.id
            ).first() is not None,
            "assignees": [
                TaskAssigneeOut(**assignee)
                for assignee in get_task_assignees(
                    task.id,
                    db
                )
            ],
            "can_edit_details": can_edit_task_details(
                task,
                current_user,
                role
            ),
            "can_manage_assignments": can_manage_task_assignments(
                task,
                current_user,
                role,
                db
            ),
            "assignable_user_ids": sorted(
                get_contractor_assignable_ids(
                    task.project_id,
                    current_user,
                    db
                )
            ) if role == "contractor" else [],
        }
    )
    
@app.get("/sheets/{sheet_id}/eligible-tasks", response_model=List[TaskOut])
def list_eligible_tasks(
    sheet_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()

    if not sheet:
        raise HTTPException(
            status_code=404,
            detail="Sheet not found"
        )

    if sheet.project_id is None:
        raise HTTPException(
            status_code=400,
            detail="Sheet not linked to a project"
        )

    role = get_project_role(current_user, sheet.project_id, db)

    if role not in ("admin", "manager", "reviewer", "contractor"):
        raise HTTPException(
            status_code=403,
            detail="Not allowed to place markers"
        )

    linked_task_ids = db.query(Marker.task_id).filter(
        Marker.task_id.isnot(None)
    )

    query = db.query(Task).filter(
        Task.project_id == sheet.project_id,
        Task.sheet_id == sheet_id,
        ~Task.id.in_(linked_task_ids)
    )

    if role == "contractor":
        query = query.filter(
            Task.created_by_user_id == current_user.user_id
        )

    tasks = query.order_by(
        Task.task_number.desc()
    ).all()

    return [
        build_task_response(
            task,
            current_user,
            role,
            db
        )
        for task in tasks
    ]

@app.get("/projects/{project_id}/tasks", response_model=List[TaskOut])
def list_project_tasks(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)

    if role is None:
        raise HTTPException(
            status_code=403,
            detail="Not a member of this project"
        )

    query = db.query(Task).filter(
        Task.project_id == project_id
    )

    if role == "subcontractor":
        query = query.filter(
            Task.id.in_(
                get_assigned_task_ids(current_user.user_id, db)
            )
        )

    tasks = query.order_by(
        Task.task_number.desc()
    ).all()

    return [
        TaskOut.model_validate(task).model_copy(
            update={
                "assignees": [
                    TaskAssigneeOut(**assignee)
                    for assignee in get_task_assignees(
                        task.id,
                        db
                    )
                ]
            }
        )
        for task in tasks
    ]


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
    if role not in ("admin", "manager", "reviewer", "contractor"):
        raise HTTPException(status_code=403, detail="Not allowed to create tasks")

    # Validate required task information
    if not task.title.strip():
        raise HTTPException(status_code=400, detail="Task title is required.")
    
    if not task.room_or_location or not task.room_or_location.strip():
        raise HTTPException(status_code=400, detail="Room/Location is required.")

    # Validate required drawing sheet association
    if task.sheet_id is None:
        raise HTTPException(status_code=400,detail="Drawing sheet is required.")
    
    sheet = db.query(Sheet).filter(
        Sheet.id == task.sheet_id
    ).first()
    
    if not sheet:
        raise HTTPException(status_code=404,detail="Drawing sheet not found.")
    
    if sheet.project_id != project_id:
        raise HTTPException(status_code=400,detail="Drawing sheet does not belong to this project.")
    
        # Resolve task assignments
    if task.assignee_ids is not None:
        assignee_ids = task.assignee_ids
    else:
        assignee_ids = resolve_legacy_assignee(project_id, task.assigned_to, db)
    
    assignee_ids = validate_task_assignees(project_id, assignee_ids, db)
    if role == "reviewer" and assignee_ids:
        raise HTTPException(
            status_code=403,
            detail="Reviewers cannot assign tasks."
            )
    if role == "contractor":
        validate_contractor_assignment_changes(
            project_id,
            assignee_ids,
            current_user,
            db
        )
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
        title=task.title.strip(),
        description=task.description,
        type=task.type,
        room_or_location=task.room_or_location.strip(),
        sheet_id=task.sheet_id,
        created_by=current_user.name,
        created_by_user_id=current_user.user_id,
        assigned_to=None,
        status="Open",
        )

    try:
        db.add(new_task)
        db.flush()

        replace_task_assignments(
            new_task,
            assignee_ids,
            db
        )

        db.commit()

    except Exception:
        db.rollback()
        raise

    db.refresh(new_task)

    return build_task_response(
        new_task,
        current_user,
        role,
        db
    )


@app.get("/tasks/{task_id}", response_model=TaskOut)
def get_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    role = get_project_role(current_user,task.project_id,db)
    require_task_visibility(task,current_user,role,db)
    
    return build_task_response(
        task,
        current_user,
        role,
        db
    )

@app.patch("/tasks/{task_id}/details", response_model=TaskOut)
def update_task_details(
    task_id: int,
    data: TaskDetailsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()

    if not task:
        raise HTTPException(
            status_code=404,
            detail="Task not found"
        )

    role = get_project_role(
        current_user, task.project_id, db
    )

    if role is None:
        raise HTTPException(
            status_code=403,
            detail="Not a member of this project"
        )

    if not can_edit_task_details(task, current_user, role):
        raise HTTPException(
            status_code=403,
            detail="Not allowed to edit this task"
        )

    title = data.title.strip()
    location = data.room_or_location.strip()

    if not title:
        raise HTTPException(
            status_code=400,
            detail="Task title is required."
        )

    if not location:
        raise HTTPException(
            status_code=400,
            detail="Room/Location is required."
        )

    task.title = title
    task.description = (data.description or "").strip() or None
    task.type = (data.type or "").strip() or None
    task.room_or_location = location

    db.commit()
    db.refresh(task)
    
    return build_task_response(
        task,
        current_user,
        role,
        db
    )


@app.patch("/tasks/{task_id}")
def update_task(
    task_id: int,
    status: Optional[str] = Form(None),
    assigned_to: Optional[str] = Form(None),
    assignee_ids: Optional[str] = Form(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = (
        db.query(Task)
        .filter(Task.id == task_id)
        .populate_existing()
        .with_for_update()
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    role = get_project_role(current_user, task.project_id, db)
    require_task_visibility(
        task,
        current_user,
        role,
        db
    )

    if assignee_ids is not None or assigned_to is not None:
        if role not in ("admin", "manager", "contractor"):
            raise HTTPException(
                status_code=403,
                detail="You are not allowed to assign tasks."
            )

        if assignee_ids is not None:
            try:
                selected_ids = json.loads(assignee_ids)
            except (json.JSONDecodeError, TypeError):
                raise HTTPException(
                    status_code=400,
                    detail="Invalid assignee list."
                )

            if not isinstance(selected_ids, list) or any(
                type(user_id) is not int
                for user_id in selected_ids
            ):
                raise HTTPException(
                    status_code=400,
                    detail="Assignee IDs must be a list of integers."
                )

        else:
            selected_ids = resolve_legacy_assignee(
                task.project_id,
                assigned_to,
                db
            )

         # Lock and refresh the task before checking assignments
        task = (
            db.query(Task)
            .filter(Task.id == task_id)
            .populate_existing()
            .with_for_update()
            .first()
        )

        if not task:
            raise HTTPException(
                status_code=404,
                detail="Task not found"
            )

        # Check whether the user can manage this task's assignments
        if not can_manage_task_assignments(
            task,
            current_user,
            role,
            db
        ):
            raise HTTPException(
                status_code=403,
                detail=(
                    "You can only manage assignments on tasks "
                    "you created or are assigned to."
                )
            )

        # Enforce contractor-specific assignment restrictions
        if role == "contractor":
            validate_contractor_assignment_changes(
                task.project_id,
                selected_ids,
                current_user,
                db,
                task_id=task.id
            )

        replace_task_assignments(
            task,
            selected_ids,
            db
        )

    if status is not None:
        valid_statuses = (
            "Open",
            "Ready for Review",
            "Closed"
        )

        if status not in valid_statuses:
            raise HTTPException(
                status_code=400,
                detail="Invalid task status."
            )

        if status == "Ready for Review":
            if role not in (
                "admin",
                "manager",
                "contractor",
                "subcontractor"
            ):
                raise HTTPException(
                    status_code=403,
                    detail="Not allowed to mark Ready for Review."
                )

            if role in ("contractor", "subcontractor"):
                if not is_task_assigned_to_user(
                    task.id,
                    current_user.user_id,
                    db
                ):
                    raise HTTPException(
                        status_code=403,
                        detail="You can only submit tasks assigned to you."
                    )

            if task.status != "Open":
                raise HTTPException(
                    status_code=400,
                    detail="Only open tasks can be marked Ready for Review."
                )

            task.status = "Ready for Review"
            task.closed_by = None
            task.closed_at = None

        elif status == "Closed":
            if role not in ("admin", "manager", "reviewer"):
                raise HTTPException(
                    status_code=403,
                    detail="Only authorized reviewers can close tasks."
                )

            if task.status != "Ready for Review":
                raise HTTPException(
                    status_code=400,
                    detail="Task must be Ready for Review before closing."
                )

            task.status = "Closed"
            task.closed_by = current_user.name
            task.closed_at = datetime.utcnow()

        elif status == "Open":
            if role not in ("admin", "manager", "reviewer"):
                raise HTTPException(
                    status_code=403,
                    detail="Only authorized reviewers can return tasks."
                )

            if task.status != "Ready for Review":
                raise HTTPException(
                    status_code=400,
                    detail="Only tasks Ready for Review can be returned to Open."
                )

            task.status = "Open"
            task.closed_by = None
            task.closed_at = None
            
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(task)

    return {
        "id": task.id,
        "status": task.status,
        "assigned_to": task.assigned_to,
        "assignees": get_task_assignees(task.id, db),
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
        if (
            role not in ("reviewer", "contractor")
            or task.created_by_user_id != current_user.user_id
        ):
            raise HTTPException(
                status_code=403,
                detail="You can only delete tasks you created."
            )

    markers = db.query(Marker).filter(Marker.task_id == task_id).all()

    if role in ("reviewer", "contractor"):
        if any(
            m.created_by_user_id != current_user.user_id
            for m in markers
        ):
            raise HTTPException(
                status_code=403,
                detail="Cannot delete a task linked to another user's marker."
            )
    
    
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
    require_task_visibility(
        task,
        current_user,
        role,
        db
    )
    
    if role not in ("admin", "manager", "reviewer", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to upload photos")

    filename = f"task_{task_id}_before_{file.filename}"
    storage.save(file.file, f"uploads/evidence/{filename}", file.content_type)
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
    require_task_visibility(
        task,
        current_user,
        role,
        db
    )
    if role not in ("admin", "manager", "reviewer", "contractor", "subcontractor"):
        raise HTTPException(status_code=403, detail="Not allowed to upload photos")

    filename = f"task_{task_id}_after_{file.filename}"
    storage.save(file.file, f"uploads/evidence/{filename}", file.content_type)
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
    assignee_id: Optional[int] = None,
    sheet_id: Optional[int] = None,
    q: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role = get_project_role(current_user, project_id, db)
    if role is None:
        raise HTTPException(
            status_code=403,
            detail="Not a member of this project"
        )

    query = db.query(Task).filter(
        Task.project_id == project_id
    )

    if role == "subcontractor":
        query = query.filter(
            Task.id.in_(
                get_assigned_task_ids(current_user.user_id, db)
            )
        )
        
    if sheet_id is not None:
        query = query.filter(Task.sheet_id == sheet_id)

    if status and status.lower() not in ("all", ""):
        s = status.lower()
        if s == "open":
            query = query.filter(Task.status == "Open")
        elif s in ("closed", "completed"):
            query = query.filter(Task.status == "Closed")
        elif s == "ready for review":
            query = query.filter(Task.status == "Ready for Review")
        else:
            query = query.filter(Task.status == status)

    if type and type.strip() and type.lower() != "all":
        query = query.filter(Task.type.ilike(f"%{type.strip()}%"))
        
    if assignee_id is not None:
        assigned_task_ids = (
            db.query(TaskAssignment.task_id)
            .filter(
                TaskAssignment.user_id == assignee_id
            )
        )

        query = query.filter(
            Task.id.in_(assigned_task_ids)
        )

    elif assigned_to and assigned_to.strip() and assigned_to.lower() != "all":
        query = query.filter(
            Task.assigned_to.ilike(
                f"%{assigned_to.strip()}%"
            )
        )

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

        # Retrieve the drawing independently of the marker
        if t.sheet_id is not None:
            sheet = db.query(Sheet).filter(
                Sheet.id == t.sheet_id,
                Sheet.project_id == project_id
            ).first()
            sheet_name = sheet.name if sheet else None

        # Retrieve the page number if a marker exists    
        if marker and marker.sheet_id == t.sheet_id:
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
                "assignees": get_task_assignees(t.id, db),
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
    require_task_visibility(
        task,
        current_user,
        role,
        db
    )
    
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
    require_task_visibility(
        task,
        current_user,
        role,
        db
    )
    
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
    require_task_visibility(
        task,
        current_user,
        role,
        db
    )
    
    if comment.user_id != current_user.user_id and role not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Not allowed to delete this comment")
    db.delete(comment)
    db.commit()
    return {"status": "deleted"}