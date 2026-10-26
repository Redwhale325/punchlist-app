import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import "./ProjectHome.css";

export default function ProjectHome() {
  const { projectId } = useParams();
  const navigate = useNavigate();

  const [project, setProject] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [tasks, setTasks] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [sheetsLoading, setSheetsLoading] = useState(true);
  const [sheetsError, setSheetsError] = useState("");

  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState("");

  const [activeSection, setActiveSection] = useState("overview");

  const [showSheetModal, setShowSheetModal] = useState(false);
  const [newSheetName, setNewSheetName] = useState("");
  const [newSheetFile, setNewSheetFile] = useState(null);

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [unassignedSheets, setUnassignedSheets] = useState([]);
  const [assignLoading, setAssignLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError("");
    setProject(null);

    fetch(`http://127.0.0.1:8000/projects/${projectId}`)
      .then((response) => {
        if (!response.ok) throw new Error("Project not found");
        return response.json();
      })
      .then((data) => setProject(data))
      .catch((err) => {
        console.error(err);
        setError("Unable to load project.");
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => {
    setSheets([]);
    setSheetsLoading(true);
    setSheetsError("");

    fetch(`http://127.0.0.1:8000/projects/${projectId}/sheets`)
      .then((response) => {
        if (!response.ok) throw new Error("Failed to load drawing sheets");
        return response.json();
      })
      .then((data) => setSheets(data))
      .catch((err) => {
        console.error(err);
        setSheetsError("Unable to load drawing sheets.");
      })
      .finally(() => setSheetsLoading(false));
  }, [projectId]);

  useEffect(() => {
    setTasks([]);
    setTasksLoading(true);
    setTasksError("");

    fetch(`http://127.0.0.1:8000/projects/${projectId}/punchlist`)
      .then((response) => {
        if (!response.ok) throw new Error("Failed to load punch list");
        return response.json();
      })
      .then((data) => setTasks(data))
      .catch((err) => {
        console.error(err);
        setTasksError("Unable to load punch list.");
      })
      .finally(() => setTasksLoading(false));
  }, [projectId]);

  const openSheet = (sheetId) => {
    navigate(`/sheets/${sheetId}`, { state: { fromProjectId: projectId } });
  };

  const handleCreateSheet = async () => {
    if (!newSheetName.trim()) return;

    const formData = new FormData();
    formData.append("name", newSheetName);
    formData.append("project_id", projectId);
    if (newSheetFile) formData.append("file", newSheetFile);

    try {
      const res = await fetch("http://127.0.0.1:8000/sheets", {
        method: "POST",
        body: formData,
      });
      if (res.ok) {
        const created = await res.json();
        setSheets([created, ...sheets]);
        setNewSheetName("");
        setNewSheetFile(null);
        setShowSheetModal(false);
      } else {
        alert("Failed to create sheet");
      }
    } catch (err) {
      console.error(err);
      alert("Error creating sheet");
    }
  };

  const openAssignModal = async () => {
    setShowAssignModal(true);
    setAssignLoading(true);
    try {
      const res = await fetch("http://127.0.0.1:8000/sheets/unassigned");
      const data = await res.json();
      setUnassignedSheets(data);
    } catch (err) {
      console.error(err);
      alert("Failed to load unassigned sheets");
    } finally {
      setAssignLoading(false);
    }
  };

  const handleAssignSheet = async (sheetId) => {
    const formData = new FormData();
    formData.append("project_id", projectId);

    try {
      const res = await fetch(`http://127.0.0.1:8000/sheets/${sheetId}/assign`, {
        method: "PATCH",
        body: formData,
      });
      if (res.ok) {
        const assigned = await res.json();
        setSheets([assigned, ...sheets]);
        setUnassignedSheets(unassignedSheets.filter((s) => s.id !== sheetId));
        setShowAssignModal(false);
      } else {
        alert("Failed to assign sheet");
      }
    } catch (err) {
      console.error(err);
      alert("Error assigning sheet");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("userName");
    navigate("/login");
  };

  if (loading) {
    return (
      <div className="project-home-page">
        <p className="project-home-loading">Loading project...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="project-home-page">
        <div className="project-home-loading">
          <button type="button" onClick={() => navigate("/projects")}>
            ← Back to Projects
          </button>
          <p role="alert">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="project-home-page">
      <header className="project-home-header">
        <button
          type="button"
          className="project-home-brand"
          onClick={() => navigate("/projects")}
          aria-label="Go to projects"
        >
          <span className="project-home-logo">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="4" y="3" width="10" height="18" rx="1" />
              <path d="M14 9h6v12H4" />
              <path d="M8 7h2M8 11h2M8 15h2M17 13h1M17 17h1" />
            </svg>
          </span>
          <span>Punch List</span>
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <button type="button" className="project-home-back" onClick={() => navigate("/projects")}>
            ← Back to Projects
          </button>
          <button type="button" className="logout-btn" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      <div className="project-home-layout">
        <aside className="project-home-sidebar">
          <div className="project-home-sidebar-title">
            <h2>{project.project_name}</h2>
            <p>Project ID: {project.project_id}</p>
          </div>

          <nav className="project-home-nav" aria-label="Project navigation">
            <button
              type="button"
              className={`project-home-nav-item ${activeSection === "overview" ? "active" : ""}`}
              onClick={() => setActiveSection("overview")}
            >
              <span aria-hidden="true">▦</span> Overview
            </button>
            <button
              type="button"
              className={`project-home-nav-item ${activeSection === "drawings" ? "active" : ""}`}
              onClick={() => setActiveSection("drawings")}
            >
              <span aria-hidden="true">▤</span> Drawings
            </button>
            <button
              type="button"
              className={`project-home-nav-item ${activeSection === "punchlist" ? "active" : ""}`}
              onClick={() => setActiveSection("punchlist")}
            >
              <span aria-hidden="true">☷</span> Punch List
            </button>
            <div className="project-home-nav-item disabled">
              <span aria-hidden="true">▧</span> Reports
              <span className="project-home-coming-soon">Later</span>
            </div>
          </nav>
        </aside>

        <main className="project-home-main">
          {activeSection === "overview" && (
            <>
              <div className="project-home-heading">
                <h1>Project Overview</h1>
                <p>{project.project_name}</p>
              </div>
              <div className="project-home-summary">
                <div className="project-home-stat-card">
                  <p>Drawing Sheets</p>
                  <h2>{sheetsLoading || sheetsError ? "—" : sheets.length}</h2>
                </div>
                <div className="project-home-stat-card">
                  <p>Open Items</p>
                  <h2>{tasksLoading || tasksError ? "—" : tasks.filter(t => t.status === "Open").length}</h2>
                </div>
              </div>
              <section className="project-home-content-card">
                <div className="project-home-section-heading">
                  <h2>Drawing Sheets</h2>
                  <button type="button" className="project-home-link" onClick={() => setActiveSection("drawings")}>
                    View All →
                  </button>
                </div>
                {sheetsLoading ? (
                  <p>Loading drawing sheets...</p>
                ) : sheetsError ? (
                  <p role="alert">{sheetsError}</p>
                ) : sheets.length === 0 ? (
                  <p>No drawing sheets found for this project.</p>
                ) : (
                  <div className="project-home-sheet-list">
                    {sheets.slice(0, 3).map((sheet) => (
                      <button type="button" key={sheet.id} className="project-home-sheet" onClick={() => openSheet(sheet.id)}>
                        <span>
                          <strong>{sheet.name}</strong>
                          <small>Status: {sheet.status}</small>
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {activeSection === "drawings" && (
            <>
              <div className="project-home-heading">
                <h1>Drawing Sheets</h1>
                <p>Drawings for {project.project_name}</p>
                <div style={{ marginTop: "12px", display: "flex", gap: "8px" }}>
                  <button type="button" className="btn-primary" onClick={() => setShowSheetModal(true)}>
                    + New Sheet
                  </button>
                  <button type="button" className="btn-secondary" onClick={openAssignModal}>
                    + Add Existing Sheet
                  </button>
                </div>
              </div>
              <section className="project-home-content-card">
                {sheetsLoading ? (
                  <p>Loading drawing sheets...</p>
                ) : sheetsError ? (
                  <p role="alert">{sheetsError}</p>
                ) : sheets.length === 0 ? (
                  <p>No drawing sheets found for this project.</p>
                ) : (
                  <div className="project-home-sheet-list">
                    {sheets.map((sheet) => (
                      <button type="button" key={sheet.id} className="project-home-sheet" onClick={() => openSheet(sheet.id)}>
                        <span>
                          <strong>{sheet.name}</strong>
                          <small>Status: {sheet.status}</small>
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {activeSection === "punchlist" && (
            <>
              <div className="project-home-heading">
                <h1>Punch List</h1>
                <p>Tasks for {project.project_name}</p>
              </div>
              <section className="project-home-content-card">
                {tasksLoading ? (
                  <p>Loading punch list...</p>
                ) : tasksError ? (
                  <p role="alert">{tasksError}</p>
                ) : tasks.length === 0 ? (
                  <p>No tasks yet. Create a task when you place a marker, or add one from this page later.</p>
                ) : (
                  <div className="project-home-sheet-list">
                    {tasks.map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        className="project-home-sheet"
                        onClick={() => t.sheet_id && openSheet(t.sheet_id)}
                        disabled={!t.sheet_id}
                      >
                        <span>
                          <strong>#{t.task_number} {t.title}</strong>
                          <small>
                            {t.status}
                            {t.sheet_name && ` · ${t.sheet_name}`}
                            {t.page_number && ` · Page ${t.page_number}`}
                            {t.room_or_location && ` · ${t.room_or_location}`}
                          </small>
                        </span>
                        {t.sheet_id && <span aria-hidden="true">→</span>}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>

      {showSheetModal && (
        <div className="modal-overlay" onClick={() => setShowSheetModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Create Sheet for this Project</h3>
            <input
              type="text"
              placeholder="Sheet name..."
              value={newSheetName}
              onChange={(e) => setNewSheetName(e.target.value)}
              style={{ width: "100%", marginBottom: "16px" }}
              autoFocus
            />
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setNewSheetFile(e.target.files[0])}
              style={{ width: "100%", marginBottom: "16px" }}
            />
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-secondary" onClick={() => setShowSheetModal(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleCreateSheet}>Create</button>
            </div>
          </div>
        </div>
      )}

      {showAssignModal && (
        <div className="modal-overlay" onClick={() => setShowAssignModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add Existing Sheet</h3>
            {assignLoading ? (
              <p>Loading...</p>
            ) : unassignedSheets.length === 0 ? (
              <p>No unassigned sheets available.</p>
            ) : (
              <div style={{ maxHeight: "300px", overflowY: "auto", marginBottom: "16px" }}>
                {unassignedSheets.map((sheet) => (
                  <button
                    key={sheet.id}
                    type="button"
                    className="btn-secondary"
                    style={{ display: "block", width: "100%", marginBottom: "8px", textAlign: "left" }}
                    onClick={() => handleAssignSheet(sheet.id)}
                  >
                    {sheet.name} <small style={{ color: "#64748b" }}>({sheet.status})</small>
                  </button>
                ))}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button className="btn-secondary" onClick={() => setShowAssignModal(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}