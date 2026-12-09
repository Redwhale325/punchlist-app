import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { authHeaders, can, getAssignableUsers } from "../auth";
import { BASE_URL } from "../api/client";
import "./ProjectHome.css";
import TaskDetailsModal from "./TaskDetailsModal";
import AssigneeSelector from "./AssigneeSelector";

export default function ProjectHome() {
  const { projectId } = useParams();
  const navigate = useNavigate();

  const [project, setProject] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [assignees, setAssignees] = useState([]);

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
  const [sheetFormError, setSheetFormError] = useState("");

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [unassignedSheets, setUnassignedSheets] = useState([]);
  const [assignLoading, setAssignLoading] = useState(false);

  const [showTaskModal, setShowTaskModal] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDescription, setNewTaskDescription] = useState("");
  const [newTaskType, setNewTaskType] = useState("");
  const [newTaskRoom, setNewTaskRoom] = useState("");
  const [newTaskSheetId, setNewTaskSheetId] = useState("");
  const [taskFormError, setTaskFormError] = useState("");

  const [newTaskAssigneeIds, setNewTaskAssigneeIds] = useState([]);

  const [selectedTaskId, setSelectedTaskId] = useState(null);

  const [inviteRole, setInviteRole] = useState("contractor");
  const [inviteLink, setInviteLink] = useState("");
  const [inviteLoading, setInviteLoading] = useState(false);
  const [members, setMembers] = useState([]);

  const [projectRole, setProjectRole] = useState(null);
  const globalRole = localStorage.getItem("role");

  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("");
  const [filterAssigned, setFilterAssigned] = useState("all");
  const [filterSheet, setFilterSheet] = useState("all");
  const [filterQ, setFilterQ] = useState("");

  function loadTasks() {
    setTasksLoading(true);
    setTasksError("");
    const params = new URLSearchParams();
    if (filterStatus && filterStatus !== "all") params.set("status", filterStatus);
    if (filterType.trim()) params.set("type", filterType.trim());
    if (filterAssigned && filterAssigned !== "all") {
      params.set("assignee_id", filterAssigned);
    }
    if (filterSheet !== "all") {
      params.set("sheet_id", filterSheet);
    }
    if (filterQ.trim()) params.set("q", filterQ.trim());
    const qs = params.toString();

    fetch(
      `${BASE_URL}/projects/${projectId}/punchlist${qs ? `?${qs}` : ""}`,
      { headers: authHeaders() }
    )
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
  }

  function loadMembers() {
    if (!can(projectRole, "invite")) return;
    fetch(`${BASE_URL}/projects/${projectId}/members`, {
      headers: authHeaders(),
    })
      .then((res) => (res.ok ? res.json() : []))
      .then(setMembers)
      .catch(console.error);
  }

  function loadAssignees() {
    fetch(`${BASE_URL}/projects/${projectId}/assignees`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : []))
      .then(setAssignees)
      .catch(() => setAssignees([]));
  }

  useEffect(() => {
    setLoading(true);
    setError("");
    setProject(null);

    fetch(`${BASE_URL}/projects/${projectId}`, {
      headers: authHeaders(),
    })
      .then((response) => {
        if (!response.ok) throw new Error("Project not found or no access");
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
    fetch(`${BASE_URL}/projects/${projectId}/my-role`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setProjectRole(d?.role || null))
      .catch(() => setProjectRole(null));
  }, [projectId]);

  useEffect(() => {
    setSheets([]);
    setSheetsLoading(true);
    setSheetsError("");

    fetch(`${BASE_URL}/projects/${projectId}/sheets`, {
      headers: authHeaders(),
    })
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
    loadTasks();
  }, [projectId, filterStatus, filterType, filterAssigned, filterSheet, filterQ]);

  useEffect(() => {
    loadAssignees();
  }, [projectId]);

  useEffect(() => {
    loadMembers();
  }, [projectId, projectRole]);

  const openSheet = (sheetId) => {
    navigate(`/sheets/${sheetId}`, { state: { fromProjectId: projectId } });
  };

  const handleViewDrawing = (sheetId, taskId) => {
    if (!sheetId) return;
    setSelectedTaskId(null);
    navigate(`/sheets/${sheetId}`, {
      state: {
        fromProjectId: projectId,
        targetTaskId: taskId,
      },
    });
  };

  const handleCloseSheetModal = () => {
    setNewSheetName("");
    setNewSheetFile(null);
    setSheetFormError("");
    setShowSheetModal(false);
  };

  const handleCreateSheet = async () => {
    setSheetFormError("");
    if (!newSheetName.trim()) return;

    if (
      newSheetFile &&
      (!newSheetFile.name.toLowerCase().endsWith(".pdf") ||
        (newSheetFile.type && newSheetFile.type !== "application/pdf"))
    ) {
      setSheetFormError("Only PDF files are allowed for drawing sheets.");
      return;
    }

    const formData = new FormData();
    formData.append("name", newSheetName);
    formData.append("project_id", projectId);
    if (newSheetFile) formData.append("file", newSheetFile);

    try {
      const res = await fetch(`${BASE_URL}/sheets`, {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      if (res.ok) {
        const created = await res.json();
        setSheets([created, ...sheets]);
        setNewSheetName("");
        setNewSheetFile(null);
        setShowSheetModal(false);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.detail || "Failed to create sheet");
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
      const res = await fetch(`${BASE_URL}/sheets/unassigned`, {
        headers: authHeaders(),
      });
      const data = await res.json();
      setUnassignedSheets(Array.isArray(data) ? data : []);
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
      const res = await fetch(`${BASE_URL}/sheets/${sheetId}/assign`, {
        method: "PATCH",
        headers: authHeaders(),
        body: formData,
      });
      if (res.ok) {
        const assigned = await res.json();
        setSheets([assigned, ...sheets]);
        setUnassignedSheets(unassignedSheets.filter((s) => s.id !== sheetId));
        setShowAssignModal(false);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.detail || "Failed to assign sheet");
      }
    } catch (err) {
      console.error(err);
      alert("Error assigning sheet");
    }
  };

  const handleCloseTaskModal = () => {
    setNewTaskTitle("");
    setNewTaskDescription("");
    setNewTaskType("");
    setNewTaskRoom("");
    setNewTaskSheetId("");
    setNewTaskAssigneeIds([]);
    setTaskFormError("");
    setShowTaskModal(false);
  };

  const handleCreateTask = async () => {
    setTaskFormError("");

    if (!newTaskTitle.trim()) {
      setTaskFormError("Task title is required.");
      return;
    }

    if (!newTaskRoom.trim()) {
      setTaskFormError("Room/Location is required.");
      return;
    }

    if (sheetsError) {
      setTaskFormError("Unable to load drawing sheets.");
      return;
    }

    if (sheets.length === 0) {
      setTaskFormError(
        "A drawing sheet must be added to this project before creating a task."
      );
      return;
    }

    if (!newTaskSheetId) {
      setTaskFormError("Drawing sheet is required.");
      return;
    }

    if (!sheets.some((sheet) => String(sheet.id) === newTaskSheetId)) {
      setTaskFormError("Please select a valid drawing sheet.");
      return;
    }

    try {
      const res = await fetch(`${BASE_URL}/projects/${projectId}/tasks`, {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          description: newTaskDescription || null,
          type: newTaskType || null,
          room_or_location: newTaskRoom.trim(),
          sheet_id: Number(newTaskSheetId),
          assignee_ids: newTaskAssigneeIds,
        }),
      });
      if (res.ok) {
        handleCloseTaskModal();
        loadTasks();
      } else {
        const err = await res.json().catch(() => ({}));
        setTaskFormError(
          typeof err.detail === "string" ? err.detail : "Failed to create task."
        );
      }
    } catch (err) {
      console.error(err);
      setTaskFormError("Error creating task");
    }
  };

  const updateTaskStatus = async (taskId, status) => {
    const formData = new FormData();
    formData.append("status", status);
    const res = await fetch(`${BASE_URL}/tasks/${taskId}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: formData,
    });
    if (res.ok) {
      loadTasks();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || "Failed to update status");
    }
  };

  const generateInvite = async () => {
    setInviteLoading(true);
    try {
      const res = await fetch(`${BASE_URL}/projects/${projectId}/invite`, {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({ role: inviteRole }),
      });
      if (res.ok) {
        const data = await res.json();
        const code =
          data.code ||
          data.invite_code ||
          (data.invite_link &&
            data.invite_link.split("/").filter(Boolean).pop());
        // Always build /join/:code on the current frontend (Vercel)
        setInviteLink(`${window.location.origin}/join/${code}`);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.detail || "Failed to generate invite");
      }
    } catch (err) {
      console.error(err);
      alert("Error generating invite");
    } finally {
      setInviteLoading(false);
    }
  };

  const copyInviteLink = () => {
    navigator.clipboard.writeText(inviteLink);
    alert("Link copied!");
  };

  const handleRemoveMember = async (userId) => {
    if (!window.confirm("Remove this member from the project?")) return;
    const res = await fetch(
      `${BASE_URL}/projects/${projectId}/members/${userId}`,
      { method: "DELETE", headers: authHeaders() }
    );
    if (res.ok) {
      loadMembers();
      loadAssignees();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || "Failed to remove member");
    }
  };

  const handleDownloadReport = (useFilters = false) => {
    const params = new URLSearchParams();

    if (useFilters) {
      if (filterStatus && filterStatus !== "all") {
        params.set("status", filterStatus);
      }
      if (filterType.trim()) {
        params.set("type", filterType.trim());
      }
      if (filterAssigned && filterAssigned !== "all") {
        params.set("assignee_id", filterAssigned);
      }
      if (filterSheet !== "all") {
        params.set("sheet_id", filterSheet);
      }
      if (filterQ.trim()) {
        params.set("q", filterQ.trim());
      }
    }

    const qs = params.toString();

    fetch(`${BASE_URL}/projects/${projectId}/report${qs ? `?${qs}` : ""}`, {
      headers: authHeaders(),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to generate report");
        return res.blob();
      })
      .then((blob) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `punchlist_${projectId}.pdf`;
        a.click();
        URL.revokeObjectURL(a.href);
      })
      .catch((err) => {
        console.error(err);
        alert(err.message || "Export failed");
      });
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("userName");
    localStorage.removeItem("role");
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
          </span>
          <span>Punch List</span>
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          {projectRole && (
            <span
              style={{
                fontSize: "12px",
                background: "#e2e8f0",
                padding: "4px 10px",
                borderRadius: "999px",
                textTransform: "capitalize",
              }}
            >
              {projectRole}
            </span>
          )}
          <button
            type="button"
            className="project-home-back"
            onClick={() => navigate("/projects")}
          >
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
              className={`project-home-nav-item ${
                activeSection === "overview" ? "active" : ""
              }`}
              onClick={() => setActiveSection("overview")}
            >
              <span aria-hidden="true">▦</span> Overview
            </button>
            <button
              type="button"
              className={`project-home-nav-item ${
                activeSection === "drawings" ? "active" : ""
              }`}
              onClick={() => setActiveSection("drawings")}
            >
              <span aria-hidden="true">▤</span> Drawings
            </button>
            <button
              type="button"
              className={`project-home-nav-item ${
                activeSection === "punchlist" ? "active" : ""
              }`}
              onClick={() => setActiveSection("punchlist")}
            >
              <span aria-hidden="true">☷</span> Punch List
            </button>
            {can(projectRole, "invite") && (
              <button
                type="button"
                className={`project-home-nav-item ${
                  activeSection === "members" ? "active" : ""
                }`}
                onClick={() => setActiveSection("members")}
              >
                <span aria-hidden="true">👤</span> Members
              </button>
            )}
          </nav>
        </aside>

        <main className="project-home-main">
          {activeSection === "overview" && (
            <>
              <div className="project-home-heading">
                <h1>Project Overview</h1>
                <p>{project.project_name}</p>
                <div style={{ marginTop: "12px" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => handleDownloadReport(false)}
                  >
                    Download Report
                  </button>
                </div>
              </div>
              <div className="project-home-summary">
                <div className="project-home-stat-card">
                  <p>Drawing Sheets</p>
                  <h2>
                    {sheetsLoading || sheetsError ? "—" : sheets.length}
                  </h2>
                </div>
                <div className="project-home-stat-card">
                  <p>Open Items</p>
                  <h2>
                    {tasksLoading || tasksError
                      ? "—"
                      : tasks.filter((t) => t.status !== "Closed").length}
                  </h2>
                </div>
              </div>
              <section className="project-home-content-card">
                <div className="project-home-section-heading">
                  <h2>Drawing Sheets</h2>
                  <button
                    type="button"
                    className="project-home-link"
                    onClick={() => setActiveSection("drawings")}
                  >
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
                      <button
                        type="button"
                        key={sheet.id}
                        className="project-home-sheet"
                        onClick={() => openSheet(sheet.id)}
                      >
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
                {can(projectRole, "uploadSheet") && (
                  <div
                    style={{ marginTop: "12px", display: "flex", gap: "8px" }}
                  >
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => setShowSheetModal(true)}
                    >
                      + New Sheet
                    </button>
                    {globalRole === "admin" && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={openAssignModal}
                      >
                        + Add Existing Sheet
                      </button>
                    )}
                  </div>
                )}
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
                      <button
                        type="button"
                        key={sheet.id}
                        className="project-home-sheet"
                        onClick={() => openSheet(sheet.id)}
                      >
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
                <div
                  style={{ marginTop: "12px", display: "flex", gap: "8px" }}
                >
                  {can(projectRole, "createTask") && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => setShowTaskModal(true)}
                    >
                      + New Task
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => handleDownloadReport(true)}
                  >
                    Download Filtered Report
                  </button>
                </div>
              </div>
              <section className="project-home-content-card">
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "8px",
                    marginBottom: "16px",
                    alignItems: "center",
                  }}
                >
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    style={{ padding: "8px", borderRadius: "6px" }}
                  >
                    <option value="all">All statuses</option>
                    <option value="Open">Open</option>
                    <option value="Ready for Review">Ready for Review</option>
                    <option value="Closed">Closed</option>
                  </select>
                  <input
                    placeholder="Type"
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                    style={{ width: 120, padding: "8px", borderRadius: "6px" }}
                  />
                  <select
                    value={filterAssigned}
                    onChange={(e) => setFilterAssigned(e.target.value)}
                    style={{ padding: "8px", borderRadius: "6px" }}
                  >
                    <option value="all">All assignees</option>
                    {assignees.map((a) => (
                      <option key={a.user_id} value={a.user_id}>
                        {a.name} ({a.role})
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterSheet}
                    onChange={(e) => setFilterSheet(e.target.value)}
                    disabled={sheetsLoading || Boolean(sheetsError)}
                    style={{ padding: "8px", borderRadius: "6px" }}
                  >
                    <option value="all">All drawings</option>
                    {sheets.map((sheet) => (
                      <option key={sheet.id} value={sheet.id}>
                        {sheet.name}
                      </option>
                    ))}
                  </select>
                  <input
                    placeholder="Search title / location..."
                    value={filterQ}
                    onChange={(e) => setFilterQ(e.target.value)}
                    style={{
                      flex: 1,
                      minWidth: 140,
                      padding: "8px",
                      borderRadius: "6px",
                    }}
                  />
                </div>

                {tasksLoading ? (
                  <p>Loading punch list...</p>
                ) : tasksError ? (
                  <p role="alert">{tasksError}</p>
                ) : tasks.length === 0 ? (
                  <p>
                    No tasks match. Create a task or place a marker on a
                    drawing.
                  </p>
                ) : (
                  <div className="project-home-sheet-list">
                    {tasks.map((t) => (
                      <div
                        key={t.id}
                        className="project-home-sheet"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "12px",
                          cursor: "default",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTaskId(t.id)}
                          style={{
                            background: "none",
                            border: "none",
                            textAlign: "left",
                            flex: 1,
                            cursor: "pointer",
                            padding: 0,
                            color: "inherit",
                          }}
                        >
                          <strong>
                            #{t.task_number} {t.title}
                          </strong>
                          <small style={{ display: "block" }}>
                            {t.status}
                            {` · Assigned: ${
                              t.assignees?.length
                                ? t.assignees.map((a) => a.name).join(", ")
                                : t.assigned_to || "Unassigned"
                            }`}
                            {t.sheet_name && ` · ${t.sheet_name}`}
                            {t.page_number && ` · Page ${t.page_number}`}
                            {t.room_or_location && ` · ${t.room_or_location}`}
                            {t.status === "Closed" && t.closed_by && (
                              <>
                                {" "}
                                · Closed by {t.closed_by}
                                {t.closed_at
                                  ? ` (${new Date(
                                      t.closed_at
                                    ).toLocaleString()})`
                                  : ""}
                              </>
                            )}
                          </small>
                        </button>
                        <div
                          style={{
                            display: "flex",
                            gap: "6px",
                            flexShrink: 0,
                          }}
                        >
                          {can(projectRole, "readyForReview") &&
                            t.status !== "Closed" &&
                            t.status !== "Ready for Review" && (
                              <button
                                type="button"
                                className="btn-secondary"
                                onClick={() =>
                                  updateTaskStatus(t.id, "Ready for Review")
                                }
                              >
                                Ready for Review
                              </button>
                            )}
                          {can(projectRole, "closeTask") &&
                            t.status !== "Closed" && (
                              <button
                                type="button"
                                className="btn-primary"
                                onClick={() =>
                                  updateTaskStatus(t.id, "Closed")
                                }
                              >
                                Close
                              </button>
                            )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {activeSection === "members" && can(projectRole, "invite") && (
            <>
              <div className="project-home-heading">
                <h1>Members</h1>
                <p>Invite and manage project members</p>
              </div>

              <section className="project-home-content-card">
                <h3>Generate Invite Link</h3>
                <div
                  style={{
                    display: "flex",
                    gap: "10px",
                    marginBottom: "16px",
                    alignItems: "center",
                  }}
                >
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    style={{
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid #e2e8f0",
                    }}
                  >
                    <option value="manager">Manager</option>
                    <option value="reviewer">Reviewer</option>
                    <option value="contractor">Contractor</option>
                    <option value="subcontractor">Subcontractor</option>
                  </select>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={generateInvite}
                    disabled={inviteLoading}
                  >
                    {inviteLoading ? "Generating..." : "Generate Link"}
                  </button>
                </div>

                {inviteLink && (
                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      marginBottom: "20px",
                    }}
                  >
                    <input
                      value={inviteLink}
                      readOnly
                      style={{
                        flex: 1,
                        padding: "8px",
                        borderRadius: "6px",
                        border: "1px solid #e2e8f0",
                      }}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={copyInviteLink}
                    >
                      Copy
                    </button>
                  </div>
                )}

                <h3>Current Members</h3>
                {members.length === 0 ? (
                  <p>
                    No members yet. Generate an invite link to add members.
                  </p>
                ) : (
                  <div className="project-home-sheet-list">
                    {members.map((m) => (
                      <div
                        key={m.id}
                        className="project-home-sheet"
                        style={{
                          cursor: "default",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span>
                          <strong>{m.name}</strong>
                          <small>
                            {m.email} · {m.role}
                          </small>
                        </span>
                        {can(projectRole, "removeMember") && (
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => handleRemoveMember(m.user_id)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>

      {showSheetModal && (
        <div className="modal-overlay" onClick={handleCloseSheetModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Create Sheet for this Project</h3>
            {sheetFormError && (
              <p
                role="alert"
                style={{ color: "#dc2626", marginBottom: "12px" }}
              >
                {sheetFormError}
              </p>
            )}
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
              accept=".pdf,application/pdf"
              onChange={(e) => setNewSheetFile(e.target.files[0])}
              style={{ width: "100%", marginBottom: "16px" }}
            />
            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
              }}
            >
              <button
                className="btn-secondary"
                onClick={handleCloseSheetModal}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={handleCreateSheet}>
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {showAssignModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowAssignModal(false)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Add Existing Sheet</h3>
            {assignLoading ? (
              <p>Loading...</p>
            ) : unassignedSheets.length === 0 ? (
              <p>No unassigned sheets available.</p>
            ) : (
              <div
                style={{
                  maxHeight: "300px",
                  overflowY: "auto",
                  marginBottom: "16px",
                }}
              >
                {unassignedSheets.map((sheet) => (
                  <button
                    key={sheet.id}
                    type="button"
                    className="btn-secondary"
                    style={{
                      display: "block",
                      width: "100%",
                      marginBottom: "8px",
                      textAlign: "left",
                    }}
                    onClick={() => handleAssignSheet(sheet.id)}
                  >
                    {sheet.name}{" "}
                    <small style={{ color: "#64748b" }}>
                      ({sheet.status})
                    </small>
                  </button>
                ))}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                className="btn-secondary"
                onClick={() => setShowAssignModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showTaskModal && (
        <div className="modal-overlay" onClick={handleCloseTaskModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Create Task</h3>
            {taskFormError && (
              <p
                role="alert"
                style={{ color: "#dc2626", marginBottom: "12px" }}
              >
                {taskFormError}
              </p>
            )}
            <input
              type="text"
              placeholder="Task title (required)"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              style={{ width: "100%", marginBottom: "12px" }}
              autoFocus
            />
            <textarea
              placeholder="Description (optional)"
              value={newTaskDescription}
              onChange={(e) => setNewTaskDescription(e.target.value)}
              style={{ width: "100%", marginBottom: "12px" }}
              rows={3}
            />
            <input
              type="text"
              placeholder="Type (optional)"
              value={newTaskType}
              onChange={(e) => setNewTaskType(e.target.value)}
              style={{ width: "100%", marginBottom: "12px" }}
            />
            <input
              type="text"
              placeholder="Room/Location (required)"
              value={newTaskRoom}
              onChange={(e) => setNewTaskRoom(e.target.value)}
              style={{ width: "100%", marginBottom: "12px" }}
            />
            <label style={{ display: "block", marginBottom: "16px" }}>
              Drawing sheet (required)
              <select
                value={newTaskSheetId}
                onChange={(e) => setNewTaskSheetId(e.target.value)}
                disabled={
                  sheetsLoading || Boolean(sheetsError) || sheets.length === 0
                }
                style={{ width: "100%", marginTop: "6px" }}
              >
                <option value="">
                  {sheetsLoading
                    ? "Loading drawing sheets..."
                    : sheetsError
                      ? "Unable to load drawing sheets"
                      : sheets.length === 0
                        ? "No drawing sheets available"
                        : "Select a drawing sheet"}
                </option>
                {sheets.map((sheet) => (
                  <option key={sheet.id} value={sheet.id}>
                    {sheet.name}
                  </option>
                ))}
              </select>
            </label>
            {can(projectRole, "assign") && (
              <AssigneeSelector
                assignees={getAssignableUsers(projectRole, assignees)}
                selectedIds={newTaskAssigneeIds}
                onChange={setNewTaskAssigneeIds}
                label="Assign to (optional)"
              />
            )}
            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
              }}
            >
              <button
                className="btn-secondary"
                onClick={handleCloseTaskModal}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={handleCreateTask}>
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedTaskId !== null && (
        <TaskDetailsModal
          key={selectedTaskId}
          taskId={selectedTaskId}
          projectRole={projectRole}
          assignees={assignees}
          onClose={() => setSelectedTaskId(null)}
          onTaskUpdated={() => loadTasks()}
          onViewDrawing={handleViewDrawing}
        />
      )}
    </div>
  );
}