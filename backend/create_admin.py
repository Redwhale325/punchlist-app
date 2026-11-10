import os
from sqlalchemy.orm import Session
from passlib.context import CryptContext
from app.database import SessionLocal, engine, Base
from app.models.user import User

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def create_admin():
    db = SessionLocal()
    try:
        # Check if admin already exists
        existing = db.query(User).filter(User.email == "admin@punchlist.com").first()
        if existing:
            print("Admin already exists")
            return
        
        admin = User(
            name="Admin",
            email="admin@punchlist.com",
            password_hash=pwd_context.hash("admin123"),
            role="admin"
        )
        db.add(admin)
        db.commit()
        print("Admin created: admin@punchlist.com / admin123")
    finally:
        db.close()

if __name__ == "__main__":
    create_admin()