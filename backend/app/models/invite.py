from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime
from app.database import Base


class Invite(Base):
    __tablename__ = "invites"

    code = Column(String, primary_key=True)
    project_id = Column(Integer, nullable=False)
    role = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)