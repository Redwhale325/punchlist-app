import os
import shutil
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime

from app.database import Base, engine, get_db
from app.models.sheet import Sheet
from app.models.marker import Marker

Base.metadata.create_all(bind=engine)

app = FastAPI()

# Serve uploaded PDFs
os.makedirs("uploads", exist_ok=True)
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class SheetOut(BaseModel):
    id: int
    name: str
    status: str
    open_items: int
    high_priority: int
    pdf_path: Optional[str] = None

    class Config:
        from_attributes = True


class MarkerCreate(BaseModel):
    page_number: int
    x_norm: float
    y_norm: float
    label: Optional[str] = None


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


@app.get("/")
def read_root():
    return {"status": "ok"}


@app.get("/sheets", response_model=List[SheetOut])
def list_sheets(db: Session = Depends(get_db)):
    return db.query(Sheet).order_by(Sheet.id.desc()).all()


@app.post("/sheets", response_model=SheetOut)
async def create_sheet(
    name: str = Form(...),
    file: UploadFile = File(None),
    db: Session = Depends(get_db),
):
    pdf_path = None

    if file and file.filename:
        filename = f"{name.replace(' ', '_').lower()}_{file.filename}"
        save_path = os.path.join("uploads", filename)

        with open(save_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        pdf_path = f"/uploads/{filename}"

    new_sheet = Sheet(name=name, pdf_path=pdf_path)
    db.add(new_sheet)
    db.commit()
    db.refresh(new_sheet)
    return new_sheet


@app.get("/sheets/{sheet_id}", response_model=SheetOut)
def get_sheet(sheet_id: int, db: Session = Depends(get_db)):
    sheet = db.query(Sheet).filter(Sheet.id == sheet_id).first()
    if not sheet:
        raise HTTPException(status_code=404, detail="Sheet not found")
    return sheet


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