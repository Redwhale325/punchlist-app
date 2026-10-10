# Punch List Application — Development Setup Guide

## 1. Purpose

This guide explains how to download, configure, run, and test the Punch List Application on a local computer.

It is intended for team members who are setting up the project for the first time.

The application foundation has already been created and uploaded to our team's GitHub repository. **Team members do not need to recreate the React or FastAPI projects from scratch.** Instead, they will download the existing code, install the necessary dependencies, configure their local environment, and verify that everything works.

This guide also explains the main files and folders created during the application foundation setup.

### Setup completion checklist

- [ ] Install the required development software
- [ ] Clone the GitHub repository
- [ ] Open the project in VS Code
- [ ] Install frontend dependencies
- [ ] Create the Python virtual environment
- [ ] Install backend dependencies
- [ ] Install and configure PostgreSQL
- [ ] Create the local development database
- [ ] Configure backend environment variables
- [ ] Configure frontend environment variables
- [ ] Start the FastAPI backend
- [ ] Test the backend API
- [ ] Start the React frontend
- [ ] Test the frontend
- [ ] Verify React communicates with FastAPI
- [ ] Test backend connection error handling
- [ ] Confirm the Git working tree is clean

---

## 2. Application Overview

The Punch List Application is being developed for our CMSC 447 Software Engineering client project. The goal is to support architectural and engineering punch-list documentation during construction inspections.

The intended workflow involves PDF drawing sheets, documenting issues and their locations, recording task details, tracking progress, and producing reports. These are project goals, not features currently available in the foundation build.

The current project foundation uses three main technologies:

| Component | Technology | Purpose |
|---|---|---|
| Frontend | React with Vite | Displays the application interface |
| Backend | Python with FastAPI | Processes requests and provides API endpoints |
| Database | PostgreSQL | Stores application data |

### How the components communicate

The React frontend communicates with FastAPI through HTTP requests.

FastAPI is responsible for communicating with PostgreSQL.

The intended architecture is:

`React Frontend → FastAPI Backend → PostgreSQL Database`

The database is not accessed directly by React.

**Current implementation status:** React successfully communicates with FastAPI, and FastAPI has a separately tested connection to PostgreSQL. The application does not yet have the complete punch-list database schema or feature-specific API endpoints.

---

**Scope note:** This document describes a Windows/PowerShell setup, matching the environment used for the initial development. Teammates using macOS or Linux will need different virtual-environment paths and possibly different installation commands.

---

## 3. Required Software

Each team member needs the following software installed locally.

### 3.1 Git

Git is used to download the project, manage branches, and track changes.

Download: https://git-scm.com/downloads

After installation, open PowerShell and run:

```powershell
git --version
```

Expected result: Git displays its installed version.

- [ ] Git installed
- [ ] Git version command works

### 3.2 Visual Studio Code

VS Code is the editor we are using to develop the application.

Download: https://code.visualstudio.com/

Open VS Code after installation.

- [ ] VS Code installed
- [ ] VS Code opens successfully

### 3.3 Node.js and npm

Node.js is needed to run the React/Vite development environment.

Download: https://nodejs.org/

Install a Node.js version compatible with the Vite version in our project (`frontend/package.json` currently lists Vite 8.3.0). If installation or startup reports a Node version error, upgrade Node.js to a supported version. Do not assume that any installed Node.js version will work.

Check the installation:

```powershell
node --version
npm.cmd --version
```

We use `npm.cmd` in PowerShell because the regular `npm` command previously encountered a PowerShell script execution restriction.

- [ ] Node.js installed
- [ ] npm available
- [ ] Both version commands work

### 3.4 Python

Python is used to run the FastAPI backend.

Our initial development setup used **Python 3.13.16**.

Download: https://www.python.org/downloads/

Check the installation:

```powershell
python --version
```

If this command does not work, check whether Python was installed correctly and whether it is available through the Windows PATH.

- [ ] Python installed
- [ ] Python version command works

### 3.5 PostgreSQL

PostgreSQL is the database management system used by the backend.

Our initial development environment used **PostgreSQL 17**.

Download: https://www.postgresql.org/download/windows/

During installation:

- Install PostgreSQL Server.
- Install pgAdmin 4.
- Use port `5432` unless the computer requires another port.
- Create and securely remember the password for the PostgreSQL `postgres` user.

**Important:** Each teammate creates their own local PostgreSQL password. Do not upload or share passwords through GitHub.

- [ ] PostgreSQL installed
- [ ] pgAdmin 4 installed
- [ ] PostgreSQL password saved securely
- [ ] PostgreSQL server running

---

## 4. Download the Existing Project from GitHub

The project is already available in the team's GitHub repository.

### 4.1 Open the repository

1. Sign in to GitHub.
2. Open the team's `Section_2_Team_5` repository.
3. Make sure you have permission to access the repository.
4. Select the **Code** button.
5. Copy the repository's HTTPS URL.

### 4.2 Clone the repository

Open PowerShell or the VS Code terminal.

Navigate to the folder where you want to keep the project.

For example:

```powershell
cd "$HOME\Documents"
mkdir Projects
cd Projects
```

If the `Projects` folder already exists, skip `mkdir Projects`. This folder location is an example; use any location where you have permission to save files.

Run:

```powershell
git clone YOUR_REPOSITORY_URL
```

Replace `YOUR_REPOSITORY_URL` with the actual GitHub repository URL.

Then enter the downloaded project folder:

```powershell
cd Section_2_Team_5
```

### 4.3 Open the project in VS Code

From the project folder, run:

```powershell
code .
```

Alternatively, open VS Code and select **File → Open Folder**, then choose `Section_2_Team_5`.

### 4.4 Verify the repository

From the cloned project folder, run:

```powershell
git branch --show-current
git status
```

The branch should normally be `main` when initially cloned, and the working tree should be clean. If GitHub's default branch differs, follow the team's agreed branch instead.

- [ ] Repository cloned
- [ ] Project opened in VS Code
- [ ] On the team's default branch (`main`)
- [ ] Working tree clean

---

## 5. Understanding the Project Files

The repository already contains the application code. **Do not recreate the frontend or backend.** The structure below lists the tracked files we verified (excluding locally generated files):

```text
Section_2_Team_5/
├── .gitignore
├── README.md
├── SETUP.md                         # This guide (after it is merged)
├── frontend/
│   ├── .env.example
│   ├── .gitignore
│   ├── .oxlintrc.json
│   ├── README.md
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js
│   ├── public/
│   │   ├── favicon.svg
│   │   └── icons.svg
│   └── src/
│       ├── App.jsx
│       ├── App.css
│       ├── index.css
│       ├── main.jsx
│       ├── assets/
│       │   ├── hero.png
│       │   ├── react.svg
│       │   └── vite.svg
│       ├── components/.gitkeep
│       ├── pages/.gitkeep
│       └── services/
│           ├── .gitkeep
│           └── api.js
└── backend/
    ├── .env.example
    ├── requirements.txt
    └── app/
        ├── __init__.py
        ├── main.py
        ├── routers/.gitkeep
        ├── models/.gitkeep
        └── database/
            ├── .gitkeep
            └── connection.py
```

### 5.1 Root files

- **`.gitignore`** — Prevents local `.env` files, `backend/.venv/`, Python caches, and other generated files from being committed. The exception `!.env.example` keeps example files tracked.
- **`README.md`** — The repository's short introduction. It currently contains only the team repository name and course description.
- **`SETUP.md`** — This step-by-step guide for new teammates.

### 5.2 Frontend files

- **`frontend/package.json`** — Lists frontend dependencies and npm commands (`dev`, `build`, `lint`, and `preview`).
- **`frontend/package-lock.json`** — Records resolved dependency versions; use `npm.cmd ci` to install from it.
- **`frontend/vite.config.js`** — Enables Vite's React plugin. No custom development port is configured.
- **`frontend/index.html`** — Contains `<div id="root"></div>` and loads `/src/main.jsx`. The browser tab title is currently `frontend`.
- **`frontend/src/main.jsx`** — Starts React, imports global styles, and renders `App.jsx` inside React `StrictMode`.
- **`frontend/src/App.jsx`** — Displays the Punch List Application heading and requests the test message from FastAPI. Shows an error message when the request fails.
- **`frontend/src/services/api.js`** — Uses `VITE_API_BASE_URL` from `frontend/.env` and sends a GET request to the backend root endpoint.
- **`frontend/src/index.css`** — Global frontend styling.
- **`frontend/src/App.css`** — Additional app styling file; not currently imported by `App.jsx`.
- **`frontend/src/components/`** — Reserved for reusable React components.
- **`frontend/src/pages/`** — Reserved for future application pages.
- **`frontend/src/assets/`** — Images and other assets stored with frontend source code.
- **`frontend/public/`** — Static files served directly, including the favicon referenced in `index.html`.
- **`frontend/.env.example`** — Tracked example of the frontend API address; copy it to a local `.env` file.
- **`frontend/.gitignore`** — Ignores `node_modules`, build output (`dist`), logs, and certain editor files.
- **`frontend/.oxlintrc.json`** — Configuration for the frontend linting tool.
- **`frontend/README.md`** — Currently contains the default React/Vite template notes; use this setup guide for team-specific instructions.
- **`.gitkeep` files** — Keep otherwise empty directories tracked by Git. They are not application functionality.

### 5.3 Backend files

- **`backend/requirements.txt`** — Lists pinned Python dependencies, including FastAPI, Uvicorn, SQLAlchemy, Psycopg, and python-dotenv.
- **`backend/app/__init__.py`** — Empty file that identifies `app` as a Python package.
- **`backend/app/main.py`** — Creates FastAPI, configures CORS for `http://localhost:5173`, and exposes `GET /` returning a test message.
- **`backend/app/database/connection.py`** — Loads database environment variables and creates a SQLAlchemy engine using `postgresql+psycopg`. Creating an engine alone does not confirm a live database connection; Section 11 runs a real query.
- **`backend/app/database/`** — Database-related code.
- **`backend/app/models/`** — Reserved for future data models.
- **`backend/app/routers/`** — Reserved for future API endpoints.
- **`backend/.env.example`** — Tracked example of PostgreSQL settings, including a password placeholder, **not a real password**.

### 5.4 Local files generated by each teammate

These files are **not** included when cloning GitHub:

| Local path | How it is created | Purpose |
|---|---|---|
| `frontend/node_modules/` | `npm.cmd ci` | Installed frontend dependencies |
| `frontend/.env` | Copy `.env.example` | Frontend API URL |
| `backend/.venv/` | `python -m venv .venv` | Isolated Python environment |
| `backend/.env` | Copy `.env.example` | Local database settings and password |
| Local PostgreSQL database | pgAdmin/PostgreSQL | Database named `punchlist_dev` |

**Security:** Never commit `.env` files or real credentials. The example files are safe to commit only while they contain placeholders and nonsecret values.

---

## 6. Install Frontend Dependencies

Open a VS Code terminal in the main project folder.

Enter the frontend folder:

```powershell
cd frontend
```

Install the dependencies recorded in the repository:

```powershell
npm.cmd ci
```

`npm ci` installs the dependencies from the existing lockfile. It is recommended for a clean setup of an already-created project.

Wait for the installation to finish.

Verify the installed packages:

```powershell
npm.cmd list --depth=0
```

The project currently includes React, React DOM, Vite, the Vite React plugin, React type definitions, and Oxlint. The dependency versions are recorded in `package.json` and `package-lock.json`.

**Do not run `npm create vite` or create a new React project.** The existing project has already been created and uploaded to GitHub.

- [ ] Frontend dependencies installed
- [ ] `node_modules` generated
- [ ] npm package list displays successfully

Optional additional checks (while inside `frontend`):

```powershell
npm.cmd run build
npm.cmd run lint
```

`build` checks whether the frontend can be bundled. `lint` runs the configured Oxlint checks. If either fails, record the error and tell the team; do not assume the failure is a missing installation.

---

## 7. Create the Python Virtual Environment

Return to the main project folder, then enter the backend folder:

```powershell
cd ../backend
```

Create the virtual environment:

```powershell
python -m venv .venv
```

This creates a local `.venv` directory inside `backend`.

We use a virtual environment so the project dependencies are separated from other Python projects on the computer.

### Why we use the Python executable directly

During the initial setup, PowerShell blocked the virtual environment activation script.

Instead of changing PowerShell security settings, we successfully used the Python executable inside the virtual environment.

Verify it works:

```powershell
.\.venv\Scripts\python.exe --version
```

- [ ] Python virtual environment created
- [ ] Virtual environment Python runs successfully

---

## 8. Install Backend Dependencies

While inside `backend`, run:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

This installs the dependencies recorded in `requirements.txt`.

Important packages include:

| Package | Purpose |
|---|---|
| FastAPI | Backend API framework |
| Uvicorn | Backend development server |
| SQLAlchemy | Database connection and data access |
| psycopg | PostgreSQL driver |
| psycopg-binary | Binary implementation for psycopg |
| python-dotenv | Loads settings from `.env` |

Verify the installation:

```powershell
.\.venv\Scripts\python.exe -m pip list
```

Check that the important packages appear.

**Do not reinstall each package manually unless troubleshooting.** The requirements file already records them.

- [ ] Python dependencies installed
- [ ] FastAPI installed
- [ ] Uvicorn installed
- [ ] SQLAlchemy installed
- [ ] psycopg installed
- [ ] python-dotenv installed

---

## 9. Create the Local PostgreSQL Database

The PostgreSQL database is not downloaded automatically from GitHub.

Each teammate must create a local development database.

### 9.1 Open pgAdmin

1. Open pgAdmin 4.
2. Connect to the local PostgreSQL server.
3. Enter the PostgreSQL password created during installation.

### 9.2 Create the database

1. Expand **Servers**.
2. Expand the local PostgreSQL server.
3. Right-click **Databases**.
4. Select **Create → Database**.
5. Enter:

   Database name: `punchlist_dev`

6. Use `postgres` as the owner for the initial local development setup.
7. Save.

### 9.3 Verify the database

Open the Query Tool for `punchlist_dev`.

Run:

```sql
SELECT current_database(), version();
```

The result should identify `punchlist_dev` and display the installed PostgreSQL version.

**Note:** This creates an empty database. We have not yet implemented the complete punch-list table structure or database migrations.

- [ ] PostgreSQL server accessible
- [ ] `punchlist_dev` database created
- [ ] SQL verification query successful

---

## 10. Configure the Backend Environment

Inside `backend`, locate the tracked `.env.example` file. It should contain the PostgreSQL settings shown below with a placeholder password.

Create a separate file named:

```text
.env
```

You can copy the example using PowerShell:

```powershell
Copy-Item .env.example .env
```

Open `backend/.env` in VS Code.

Configure the values:

```dotenv
DB_HOST=localhost
DB_PORT=5432
DB_NAME=punchlist_dev
DB_USER=postgres
DB_PASSWORD=YOUR_LOCAL_POSTGRES_PASSWORD
```

Replace `YOUR_LOCAL_POSTGRES_PASSWORD` with your own PostgreSQL password.

If you installed PostgreSQL on a different port, update `DB_PORT` accordingly.

Save the file.

**Security:** Do not commit `backend/.env` to GitHub. It contains private database credentials.

- [ ] Backend `.env` created
- [ ] Database name configured
- [ ] PostgreSQL username configured
- [ ] Local database password configured
- [ ] File saved

---

## 11. Test the Backend Database Connection

While inside `backend`, run:

```powershell
.\.venv\Scripts\python.exe -c "from app.database.connection import engine; from sqlalchemy import text; conn = engine.connect(); print(conn.execute(text('SELECT current_database()')).scalar()); conn.close()"
```

Expected output:

```text
punchlist_dev
```

### What this test does

1. Imports the SQLAlchemy engine from our connection file.
2. Opens a connection to PostgreSQL.
3. Executes a simple SQL query.
4. Retrieves the current database name.
5. Prints the result.
6. Closes the connection.

If `punchlist_dev` appears, the Python backend can successfully connect to the local database.

- [ ] Database connection successful
- [ ] Query returned `punchlist_dev`

---

## 12. Start the FastAPI Backend

While inside `backend`, run:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Expected output includes:

```text
Uvicorn running on http://127.0.0.1:8000
Application startup complete.
```

The `--reload` option automatically restarts the development server when backend Python files change.

Leave this terminal running.

### 12.1 Test the API in a browser

Open:

http://127.0.0.1:8000/

Expected JSON response:

```json
{
  "message": "Punch List API is running"
}
```

### 12.2 Test using FastAPI documentation

Open:

http://127.0.0.1:8000/docs

1. Expand **GET /**.
2. Select **Try it out**.
3. Select **Execute**.
4. Check the response.

Expected results:

- HTTP status code: `200`
- JSON message: `Punch List API is running`

- [ ] FastAPI server starts
- [ ] Root endpoint works
- [ ] API documentation opens
- [ ] GET request returns HTTP 200
- [ ] Correct JSON response returned

---

## 13. Configure the Frontend Environment

Keep FastAPI running.

Open a second VS Code terminal.

Navigate to the frontend folder from the project root:

```powershell
cd frontend
```

Locate:

```text
.env.example
```

Create your local environment file:

```powershell
Copy-Item .env.example .env
```

Open `frontend/.env`.

It should contain:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
```

Save the file.

**Restart Vite if you change `frontend/.env` while the development server is already running.**

### Why this setting exists

React needs to know where the FastAPI backend is running.

Rather than writing the backend address directly in the application code, `api.js` reads the value from the Vite environment variable.

Environment variables beginning with `VITE_` are accessible in browser-side JavaScript. Never store private passwords in them.

- [ ] Frontend `.env` created
- [ ] Backend API address configured
- [ ] File saved

---

## 14. Start the React Frontend

In the frontend terminal, run:

```powershell
npm.cmd run dev
```

Expected output includes:

```text
VITE ready
Local: http://localhost:5173/
```

Open:

http://localhost:5173/

Expected page:

**Punch List Application**

Backend Status: Punch List API is running

This confirms React can send a request to FastAPI and display the response.

### How the request works

1. The browser loads the React application.
2. `App.jsx` calls the function from `services/api.js`.
3. `api.js` sends a GET request to the FastAPI address.
4. FastAPI processes the request.
5. FastAPI returns a JSON response.
6. React displays the message on the page.

- [ ] React server starts
- [ ] React page opens
- [ ] Backend message displays correctly

---

## 15. Test the Frontend and Backend Connection

We tested three different situations during development.

### Test 1 — Successful connection

Make sure both servers are running.

Refresh the React page.

Expected:

```text
Backend Status: Punch List API is running
```

- [ ] Test passed

### Test 2 — Backend unavailable

1. Go to the terminal running FastAPI.
2. Press `Ctrl + C` 