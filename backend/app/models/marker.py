from sqlalchemy import Column, Integer, Float, String, DateTime, ForeignKey
from sqlalchemy.sql import func
from app.database import Base

class Marker(Base):
    __tablename__ = "markers"

    id = Column(Integer, primary_key=True, index=True)
    sheet_id = Column(Integer, ForeignKey("sheets.id"), nullable=False)
    page_number = Column(Integer, nullable=False, default=1)
    x_norm = Column(Float, nullable=False)
    y_norm = Column(Float, nullable=False)
    label = Column(String, nullable=True)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=True)
    created_by_user_id = Column(
        Integer,
        ForeignKey("users.user_id"),
        nullable=True
    )
    created_at = Column(DateTime(timezone=True), server_default=func.now())