import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { BASE_URL } from "../api/client";
import "./Home.css";

export default function Home() {
  const navigate = useNavigate();

  // Existing drawing sheet functionality
  const [sheets, setSheets] = useState([]);
  const [search, setSearch] = useState("");
  const [sheetsLoading, setSheetsLoading] = useState(true);
  const [sheetsError, setSheetsError] = useState("");

  const [newSheetName, setNewSheetName] = useState("");
  const [newSheetFile, setNewSheetFile] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [creatingSheet, setCreatingSheet] = useState(false);
  const [sheetFormError, setSheetFormError] = useState("");


  // Project dashboard functionality
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState("");

  // Load projects independently
  useEffect(() => {
    fetch(`${BASE_URL}/projects`)
      .then((res) => {
        if (!res.ok) {
          throw new Error("Failed to load projects");
        }
        return res.json();
      })
      .then((data) => {
        setProjects(data);
      })
      .catch((err) => {
        console.error("Failed to load projects:", err);
        setProjectsError("Unable to load projects.");
      })
      .finally(() => {
        setProjectsLoading(false);
      });
  }, []);

  // Load drawing sheets independently
  useEffect(() => {
    fetch(`${BASE_URL}/sheets`)
      .then((res) => {
        if (!res.ok) {
          throw new Error("Failed to load drawing sheets");
        }
        return res.json();
      })
      .then((data) => {
        setSheets(data);
      })
      .catch((err) => {
        console.error("Failed to load sheets:", err);
        setSheetsError("Unable to load drawing sheets.");
      })
      .finally(() => {
        setSheetsLoading(false);
      });
  }, []);

  // Existing sheet search
  const filteredSheets = sheets.filter((sheet) =>
    sheet.name.toLowerCase().includes(search.toLowerCase())
  );
  
  const handleCloseSheetModal = () => {
    if (creatingSheet) return;
    setNewSheetName("");
    setNewSheetFile(null);
    setSheetFormError("");
    setShowModal(false);
  };

  // Existing sheet creation and optional PDF upload
  const handleCreateSheet = async () => {
    if (!newSheetName.trim() || creatingSheet) return;
    
    setSheetFormError("");
    
    if (newSheetFile && (!newSheetFile.name.toLowerCase().endsWith(".pdf") || (newSheetFile.type && newSheetFile.type !== "application/pdf"))) {
      setSheetFormError("Only PDF files are allowed for drawing sheets.");
      return;
    }

    setCreatingSheet(true);

    try {
      const formData = new FormData();
      formData.append("name", newSheetName);

      if (newSheetFile) {
        formData.append("file", newSheetFile);
      }

      const res = await fetch(`${BASE_URL}/sheets`, {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        const created = await res.json();

        setSheets((previous) => [created, ...previous]);
        setNewSheetName("");
        setNewSheetFile(null);
        setShowModal(false);
      } else {
        const errText = await res.text();
        console.error("Create failed:", res.status, errText);

        alert(
          `Failed to create sheet (status ${res.status}). Check console for details.`
        );
      }
    } catch (err) {
      console.error("Create sheet threw an exception:", err);

      alert(`Something went wrong creating the sheet: ${err.message}`);
    } finally {
      setCreatingSheet(false);
    }
  };

  const openProjects = () => {
    navigate("/projects");
  };

  return (
    <div className="home">
      {/* Header */}
      <header className="header">
        <div className="header-left">
          <div className="logo">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="4" y="3" width="10" height="18" rx="1" />
              <path d="M14 9h6v12H4" />
              <path d="M8 7h2M8 11h2M8 15h2M17 13h1M17 17h1" />
            </svg>
          </div>

          <h1>Punch List</h1>
        </div>

        <div className="header-right">
          {/* Reserved for future account/profile navigation */}
        </div>
      </header>

      <main className="main">
        {/* Dashboard heading */}
        <div className="dashboard-heading">
          <div>
            <h2>Dashboard</h2>
            <p>Overview of your construction projects</p>
          </div>

          <button
            type="button"
            className="dashboard-link"
            onClick={openProjects}
          >
            View Projects →
          </button>
        </div>

        {/* Dashboard statistics */}
        <div className="stats">
          <div className="stat-card">
            <p className="stat-label">Projects</p>
            <p className="stat-value">
              {projectsLoading || projectsError
                ? "—"
                : projects.length}
            </p>
          </div>

          <div className="stat-card">
            <p className="stat-label">Open Items</p>
            <p className="stat-value">
              {sheetsLoading || sheetsError
                ? "—"
                : sheets.reduce(
                    (sum, sheet) => sum + (sheet.open_items || 0),
                    0
                  )}
            </p>
          </div>

          <div className="stat-card">
            <p className="stat-label">High Priority</p>
            <p className="stat-value danger">
              {sheetsLoading || sheetsError
                ? "—"
                : sheets.reduce(
                    (sum, sheet) => sum + (sheet.high_priority || 0),
                    0
                  )}
            </p>
          </div>
        </div>

        {/* My Projects */}
        <section className="dashboard-section">
          <div className="section-heading">
            <h2>My Projects</h2>

            <button
              type="button"
              className="dashboard-link"
              onClick={openProjects}
            >
              View All →
            </button>
          </div>

          {projectsLoading ? (
            <p className="empty">Loading projects...</p>
          ) : projectsError ? (
            <p className="empty" role="alert">
              {projectsError}
            </p>
          ) : projects.length === 0 ? (
            <div className="dashboard-empty-state">
              <p>No projects yet.</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => navigate("/projects/new")}
              >
                + New Project
              </button>
            </div>
          ) : (
            <div className="sheets-list">
              {projects.slice(0, 3).map((project) => (
                <button
                  type="button"
                  key={project.project_id}
                  className="sheet-card dashboard-project-card"
                  onClick={() =>
                    navigate(`/projects/${project.project_id}`)
                  }
                >
                  <div className="sheet-info">
                    <div className="sheet-title-row">
                      <span className="project-folder" aria-hidden="true">
                        <svg
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3V7Z" />
                          <path d="M3 11h18" />
                        </svg>
                      </span>

                      <h3>{project.project_name}</h3>
                    </div>
                  </div>

                  <span className="sheet-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Existing drawing sheets */}
        <section className="dashboard-section">
          <div className="section-heading">
            <h2>Drawing Sheets</h2>

            <button
              type="button"
              className="dashboard-link"
              onClick={() => setShowModal(true)}
            >
              + New Sheet
            </button>
          </div>

          <input
            type="text"
            placeholder="Search sheets..."
            aria-label="Search drawing sheets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="search-input dashboard-search"
          />

          {sheetsLoading ? (
            <p className="empty">Loading sheets...</p>
          ) : sheetsError ? (
            <p className="empty" role="alert">
              {sheetsError}
            </p>
          ) : filteredSheets.length === 0 ? (
            <p className="empty">
              {search
                ? "No drawing sheets match your search."
                : "No drawing sheets found."}
            </p>
          ) : (
            <div className="sheets-list">
              {filteredSheets.map((sheet) => (
                <button
                  type="button"
                  key={sheet.id}
                  className="sheet-card dashboard-project-card"
                  onClick={() => navigate(`/sheets/${sheet.id}`)}
                >
                  <div className="sheet-info">
                    <div className="sheet-title-row">
                      <h3>{sheet.name}</h3>

                      <span
                        className={`badge ${
                          sheet.status === "Active"
                            ? "badge-active"
                            : "badge-closed"
                        }`}
                      >
                        {sheet.status}
                      </span>
                    </div>

                    <p className="sheet-meta">
                      {sheet.open_items} open ·{" "}
                      {sheet.high_priority} high priority
                    </p>
                  </div>

                  <span className="sheet-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Existing New Sheet modal */}
      {showModal && (
        <div
          className="modal-overlay"
          onClick={handleCloseSheetModal}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Create New Sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Create New Sheet</h3>
            {sheetFormError && (
              <p role="alert" style={{ color: "#dc2626", marginBottom: "12px" }}>
                {sheetFormError}
                </p>
              )}

            <input
              type="text"
              placeholder="Sheet name..."
              aria-label="Sheet name"
              value={newSheetName}
              onChange={(e) => setNewSheetName(e.target.value)}
              className="search-input"
              style={{ width: "100%", marginBottom: "16px", boxSizing: "border-box" }}
              autoFocus
              disabled={creatingSheet}
            />

            <input
              type="file"
              accept=".pdf,application/pdf"
              aria-label="Upload PDF"
              onChange={(e) => setNewSheetFile(e.target.files[0] || null)}
              style={{ width: "100%", marginBottom: "16px" }}
              disabled={creatingSheet}
            />

            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
              }}
            >
              <button
                type="button"
                className="btn-secondary"
                onClick={handleCloseSheetModal}
                disabled={creatingSheet}
              >
                Cancel
              </button>

              <button
                type="button"
                className="btn-primary"
                onClick={handleCreateSheet}
                disabled={creatingSheet || !newSheetName.trim()}
              >
                {creatingSheet ? "Creating..." : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}