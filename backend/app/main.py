import os
import shutil
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from typing import List, Optional
from datetime import datetime, date
from passlib.context import CryptContext
from app.database import Base, engine, get_db
from app.models.sheet import Sheet
from app.models.marker import Marker
from app.models.project import Project
from app.models.task import Task
from app.models.user import User

Base.metadata.create_all(bind=engine)
app = FastAPI()

os.makedirs("uploads", exist_ok=True)
os.makedirs("uploads/evidence", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:5178", "http://localhost:5179"],
    allow_methods=["*"],
    allow_headers=["*"],
)

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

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
    return {"access_token": f"user-{user.user_id}", "user_id": user.user_id, "name": user.name}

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
def create_project(project: ProjectCreate, db: Session = Depends(get_db)):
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
    return {"project_id": new_project.project_id, "project_name": new_project.project_name}

@app.get("/projects")
def list_projects(db: Session = Depends(get_db)):
    projects = db.query(Project).order_by(Project.project_id.desc()).all()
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
def get_project(project_id: int, db: Session = Depends(get_db)):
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
def list_sheets(db: Session = Depends(get_db)):
    return db.query(Sheet).order_by(Sheet.id.desc()).all()

@app.get("/projects/{project_id}/sheets", response_model=List[SheetOut])
def list_project_sheets(project_id: int, db: Session = Depends(get_db)):
    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return db.query(Sheet).filter(Sheet.project_id == project_id).order_by(Sheet.id.desc()).all()

@app.post("/sheets", response_model=SheetOut)
async def create_sheet(
    name: str = Form(...),
    project_id: Optional[int] = Form(None),
    file: UploadFile = File(None),
    db: Session = Depends(get_db),
):
    if project_id is not None:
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
def list_unassigned_sheets(db: Session = Depends(get_db)):
    return db.query(Sheet).filter(Sheet.project_id.is_(None)).order_by(Sheet.id.desc()).all()

@app.patch("/sheets/{sheet_id}/assign", response_model=SheetOut)
def assign_sheet_to_project(sheet_id: int, project_id: int = Form(...), db: Session = Depends(get_db)):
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
def get_sheet(sheet_id: int, db: Session = Depends(get_db)):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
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
    created_at: Optional[datetime] = None
    class Config:
        from_attributes = True

@app.get("/sheets/{sheet_id}/markers", response_model=List[MarkerOut])
def list_markers(sheet_id: int, db: Session = Depends(get_db)):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    return db.query(Marker).filter(Marker.sheet_id == sheet_id).all()

@app.post("/sheets/{sheet_id}/markers", response_model=MarkerOut)
def create_marker(sheet_id: int, marker: MarkerCreate, db: Session = Depends(get_db)):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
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

@app.delete("/markers/{marker_id}")
def delete_marker(marker_id: int, db: Session = Depends(get_db)):
    marker = db.query(Marker).filter(Marker.id == marker_id).first()
    if not marker:
        raise HTTPException(status_code=404, detail="Marker not found")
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
    created_at: Optional[datetime] = None
    class Config:
        from_attributes = True

@app.get("/projects/{project_id}/tasks", response_model=List[TaskOut])
def list_project_tasks(project_id: int, db: Session = Depends(get_db)):
    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return db.query(Task).filter(Task.project_id == project_id).order_by(Task.task_number.desc()).all()

@app.post("/projects/{project_id}/tasks", response_model=TaskOut, status_code=201)
def create_task(project_id: int, task: TaskCreate, db: Session = Depends(get_db)):
    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    last = db.query(Task).filter(Task.project_id == project_id).order_by(Task.task_number.desc()).first()
    next_number = (last.task_number + 1) if last else 1
    new_task = Task(
        project_id=project_id,
        task_number=next_number,
        title=task.title,
        description=task.description,
        type=task.type,
        room_or_location=task.room_or_location,
        sheet_id=task.sheet_id,
        created_by=task.created_by,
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
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if status:
        task.status = status
    db.commit()
    db.refresh(task)
    return task

@app.post("/tasks/{task_id}/evidence")
async def upload_evidence(
    task_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    filename = f"task_{task_id}_{file.filename}"
    save_path = os.path.join("uploads/evidence", filename)
    with open(save_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    return {"filename": filename, "path": f"/uploads/evidence/{filename}"}

@app.get("/projects/{project_id}/punchlist")
def list_punchlist(project_id: int, db: Session = Depends(get_db)):
    project = db.query(Project).filter(Project.project_id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    tasks = db.query(Task).filter(Task.project_id == project_id).order_by(Task.task_number.desc()).all()
    result = []
    for t in tasks:
        marker = db.query(Marker).filter(Marker.task_id == t.id).first()
        sheet_name = None
        page_number = None
        if marker:
            sheet = db.query(Sheet).filter(Sheet.id == marker.sheet_id).first()
            sheet_name = sheet.name if sheet else None
            page_number = marker.page_number
        result.append({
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
            "created_at": t.created_at,
        })
    return result