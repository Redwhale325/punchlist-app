from sqlalchemy import Column, Integer, ForeignKey, UniqueConstraint
from app.database import Base


class TaskAssignment(Base):
    __tablename__ = "task_assignments"

    __table_args__ = (
        UniqueConstraint(
            "task_id", "user_id", name="uq_task_user"
        ),
    )

    id = Column(Integer, primary_key=True)

    task_id = Column(
        Integer,
        ForeignKey(
            "tasks.id",
            name="fk_assignment_task",
            ondelete="CASCADE"
        ),
        nullable=False
    )

    user_id = Column(
        Integer,
        ForeignKey(
            "users.user_id",
            name="fk_assignment_user"
        ),
        nullable=False,
        index=True
    )