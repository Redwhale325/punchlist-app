from sqlalchemy import Column, Integer, String, DateTime, Text, ForeignKey
from sqlalchemy.sql import func
from app.database import Base


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.project_id"), nullable=False)
    task_number = Column(Integer, nullable=False)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String, default="Open")  # Open, In Progress, Ready for Review, Closed
    type = Column(String, nullable=True)     # Electrical, Plumbing, Leak, etc.
    room_or_location = Column(String, nullable=True)
    sheet_id = Column(Integer, ForeignKey("sheets.id"), nullable=True)
    created_by = Column(String, nullable=True)
    assigned_to = Column(String, nullable=True)  # person responsible for the task

    before_image = Column(String, nullable=True)
    after_image = Column(String, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())