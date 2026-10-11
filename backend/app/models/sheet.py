from sqlalchemy import Column, Integer, String, DateTime, Text, ForeignKey
from sqlalchemy.sql import func
from app.database import Base


class Sheet(Base):
    __tablename__ = "sheets"

    id = Column(Integer, primary_key=True, index=True)

    # Connect a drawing sheet to a project
    project_id = Column(Integer, ForeignKey("projects.project_id"), nullable=True)

    name = Column(String, nullable=False)
    status = Column(String, default="Active")
    open_items = Column(Integer, default=0)
    high_priority = Column(Integer, default=0)
    pdf_path = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())