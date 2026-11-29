import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Document, Page, pdfjs } from "react-pdf";
import { authHeaders, can } from "../auth";
import "./SheetDetail.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export default function SheetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fromProjectId = location.state?.fromProjectId;

  const [sheet, setSheet] = useState(null);
  const [numPages, setNumPages] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [markers, setMarkers] = useState([]);
  const [placingMarker, setPlacingMarker] = useState(false);
  const pageWrapperRef = useRef(null);

  const [projectRole, setProjectRole] = useState(null);
  const [assignees, setAssignees] = useState([]);

  const [showTaskForm, setShowTaskForm] = useState(false);
  const [pendingClick, setPendingClick] = useState(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskType, setTaskType] = useState("");
  const [taskRoom, setTaskRoom] = useState("");
  const [taskAssignedTo, setTaskAssignedTo] = useState("");

  const [selectedTask, setSelectedTask] = useState(null);
  const [assignName, setAssignName] = useState("");
  const [beforeFile, setBeforeFile] = useState(null);
  const [afterFile, setAfterFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [comments, setComments] = useState([]);
  const [commentBody, setCommentBody] = useState("");

  const [showExportModal, setShowExportModal] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("");
  const [filterAssigned, setFilterAssigned] = useState("");
  const [filterPhotos, setFilterPhotos] = useState("all");

  const projectId = fromProjectId || sheet?.project_id;

  useEffect(() => {
    fetch(`http://127.0.0.1:8000/sheets/${id}`, {
      headers: authHeaders(),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load sheet");
        return res.json();
      })
      .then((data) => {
        setSheet(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    fetch(`http://127.0.0.1:8000/sheets/${id}/markers`, {
      headers: authHeaders(),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load markers");
        return res.json();
      })
      .then(setMarkers)
      .catch(console.error);
  }, [id]);

  useEffect(() => {
    if (!projectId) return;
    fetch(`http://127.0.0.1:8000/projects/${projectId}/my-role`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setProjectRole(d?.role || null))
      .catch(() => setProjectRole(null));

    fetch(`http://127.0.0.1:8000/projects/${projectId}/assignees`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : []))
      .then(setAssignees)
      .catch(() => setAssignees([]));
  }, [projectId]);

  const loadComments = (taskId) => {
    fetch(`http://127.0.0.1:8000/tasks/${taskId}/comments`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : []))
      .then(setComments)
      .catch(() => setComments([]));
  };

  const handlePageClick = (e) => {
    if (!placingMarker || !pageWrapperRef.current) return;
    const rect = pageWrapperRef.current.getBoundingClientRect();
    setPendingClick({
      xNorm: (e.clientX - rect.left) / rect.width,
      yNorm: (e.clientY - rect.top) / rect.height,
    });
    setShowTaskForm(true);
  };

  const handleCreateTaskAndMarker = async () => {
    if (!taskTitle.trim() || !pendingClick) return;
    const pid = fromProjectId || sheet?.project_id;
    if (!pid) {
      alert("No project linked");
      return;
    }

    const taskRes = await fetch(
      `http://127.0.0.1:8000/projects/${pid}/tasks`,
      {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          title: taskTitle,
          description: taskDescription || null,
          type: taskType || null,
          room_or_location: taskRoom || null,
          sheet_id: Number(id),
          assigned_to: taskAssignedTo || null,
        }),
      }
    );

    if (!taskRes.ok) {
      const err = await taskRes.json().catch(() => ({}));
      alert(err.detail || "Failed to create task");
      return;
    }
    const task = await taskRes.json();

    const markerRes = await fetch(
      `http://127.0.0.1:8000/sheets/${id}/markers`,
      {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          page_number: pageNumber,
          x_norm: pendingClick.xNorm,
          y_norm: pendingClick.yNorm,
          label: taskTitle,
          task_id: task.id,
        }),
      }
    );

    if (markerRes.ok) {
      const marker = await markerRes.json();
      setMarkers((prev) => [...prev, marker]);
    } else {
      const err = await markerRes.json().catch(() => ({}));
      alert(err.detail || "Task created but marker failed");
    }

    setShowTaskForm(false);
    setPlacingMarker(false);
    setPendingClick(null);
    setTaskTitle("");
    setTaskDescription("");
    setTaskType("");
    setTaskRoom("");
    setTaskAssignedTo("");
  };

  const openTaskDetail = async (marker) => {
    if (!marker.task_id) {
      alert("This marker has no linked task.");
      return;
    }
    const res = await fetch(
      `http://127.0.0.1:8000/tasks/${marker.task_id}`,
      { headers: authHeaders() }
    );
    if (!res.ok) {
      alert("Failed to load task");
      return;
    }
    const task = await res.json();
    setSelectedTask({ ...task, markerId: marker.id });
    setAssignName(task.assigned_to || "");
    setBeforeFile(null);
    setAfterFile(null);
    setCommentBody("");
    loadComments(task.id);
  };

  const saveAssignment = async () => {
    if (!selectedTask) return;
    const formData = new FormData();
    formData.append("assigned_to", assignName);
    const res = await fetch(
      `http://127.0.0.1:8000/tasks/${selectedTask.id}`,
      {
        method: "PATCH",
        headers: authHeaders(),
        body: formData,
      }
    );
    if (res.ok) {
      const updated = await res.json();
      setSelectedTask((prev) => ({
        ...prev,
        assigned_to: updated.assigned_to,
      }));
      alert("Assignment saved");
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || "Failed to save assignment");
    }
  };

  const setTaskStatus = async (status) => {
    if (!selectedTask) return;
    const formData = new FormData();
    formData.append("status", status);
    const res = await fetch(
      `http://127.0.0.1:8000/tasks/${selectedTask.id}`,
      {
        method: "PATCH",
        headers: authHeaders(),
        body: formData,
      }
    );
    if (res.ok) {
      const updated = await res.json();
      setSelectedTask((prev) => ({
        ...prev,
        status: updated.status,
        closed_by: updated.closed_by,
        closed_at: updated.closed_at,
      }));
      if (status === "Closed") {
        setSelectedTask(null);
        alert("Task marked complete.");
      }
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || "Failed to update status");
    }
  };

  const uploadImage = async (type) => {
    if (!selectedTask) return;
    const file = type === "before" ? beforeFile : afterFile;
    if (!file) {
      alert(`Select a ${type} image first`);
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append("file", file);

    const endpoint =
      type === "before"
        ? `http://127.0.0.1:8000/tasks/${selectedTask.id}/before-image`
        : `http://127.0.0.1:8000/tasks/${selectedTask.id}/after-image`;

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: authHeaders(),
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Upload failed");
      }
      const data = await res.json();

      setSelectedTask((prev) => ({
        ...prev,
        [type === "before" ? "before_image" : "after_image"]: data.path,
      }));

      if (type === "before") setBeforeFile(null);
      else setAfterFile(null);
    } catch (err) {
      console.error(err);
      alert(err.message || `Failed to upload ${type} image`);
    } finally {
      setUploading(false);
    }
  };

  const postComment = async () => {
    if (!commentBody.trim() || !selectedTask) return;
    const res = await fetch(
      `http://127.0.0.1:8000/tasks/${selectedTask.id}/comments`,
      {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({ body: commentBody }),
      }
    );
    if (res.ok) {
      setCommentBody("");
      loadComments(selectedTask.id);
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || "Failed to post comment");
    }
  };

  const handleDeleteMarker = async (markerId) => {
    if (!window.confirm("Delete this marker and its task?")) return;

    const mRes = await fetch(
      `http://127.0.0.1:8000/markers/${markerId}`,
      { method: "DELETE", headers: authHeaders() }
    );
    if (!mRes.ok) {
      const err = await mRes.json().catch(() => ({}));
      alert(err.detail || "Failed to delete marker");
      return;
    }

    if (selectedTask?.id) {
      await fetch(`http://127.0.0.1:8000/tasks/${selectedTask.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
    }

    setMarkers((prev) => prev.filter((m) => m.id !== markerId));
    setSelectedTask(null);
  };

  const handleExportReport = () => {
    setMenuOpen(false);
    setShowExportModal(true);
  };

  const exportMarkup = async () => {
    setMenuOpen(false);
    const res = await fetch(
      `http://127.0.0.1:8000/sheets/${id}/export-markup?page=${pageNumber}`,
      { headers: authHeaders() }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || "Export failed");
      return;
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `sheet_${id}_page_${pageNumber}_markup.png`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const runExport = () => {
    const pid = fromProjectId || sheet?.project_id;
    if (!pid) {
      alert("No project linked to this sheet");
      return;
    }

    const params = new URLSearchParams();
    if (filterStatus && filterStatus !== "all") params.set("status", filterStatus);
    if (filterType.trim()) params.set("type", filterType.trim());
    if (filterAssigned.trim()) params.set("assigned_to", filterAssigned.trim());
    if (filterPhotos && filterPhotos !== "all") params.set("photos", filterPhotos);

    const qs = params.toString();
    const url = `http://127.0.0.1:8000/projects/${pid}/report${qs ? `?${qs}` : ""}`;

    fetch(url, { headers: authHeaders() })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to generate report");
        return res.blob();
      })
      .then((blob) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `punchlist_${pid}.pdf`;
        a.click();
        URL.revokeObjectURL(a.href);
        setShowExportModal(false);
      })
      .catch((err) => {
        console.error(err);
        alert(err.message || "Export failed");
      });
  };

  if (loading) return <div className="loading">Loading sheet...</div>;
  if (!sheet) return <div className="loading">Sheet not found</div>;

  const markersOnThisPage = markers.filter((m) => m.page_number === pageNumber);

  return (
    <div className="sheet-detail">
      <header className="sheet-header">
        <button
          className="back-btn"
          onClick={() =>
            navigate(fromProjectId ? `/projects/${fromProjectId}` : "/")
          }
        >
          ← Back
        </button>
        <h1>{sheet.name}</h1>
        <div className="header-actions">
          {can(projectRole, "placeMarker") && (
            <button
              className={placingMarker ? "btn-primary" : "btn-secondary"}
              onClick={() => setPlacingMarker((p) => !p)}
            >
              {placingMarker
                ? "Click on the drawing to place..."
                : "+ Add Marker"}
            </button>
          )}
          <button
            className="btn-secondary"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            ⋮ Menu
          </button>
          {menuOpen && (
            <div className="popup-menu">
              <button onClick={() => alert("Coming soon")}>+ New Page</button>
              <button onClick={() => alert("Coming soon")}>Insert PDF</button>
              <button onClick={handleExportReport}>Export Report (PDF)</button>
              <button onClick={exportMarkup}>
                Export marked-up drawing (page {pageNumber})
              </button>
              <button onClick={() => setMenuOpen(false)}>Close</button>
            </div>
          )}
        </div>
      </header>

      <div className="pdf-container">
        {sheet.pdf_path ? (
          <>
            <div
              ref={pageWrapperRef}
              style={{ position: "relative", display: "inline-block" }}
            >
              <Document
                file={`http://127.0.0.1:8000${sheet.pdf_path}`}
                onLoadSuccess={({ numPages }) => setNumPages(numPages)}
              >
                <Page pageNumber={pageNumber} width={900} />
              </Document>

              {placingMarker && can(projectRole, "placeMarker") && (
                <div
                  onClick={handlePageClick}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    zIndex: 10,
                    cursor: "crosshair",
                    background: "rgba(0,0,0,0.01)",
                  }}
                />
              )}

              {markersOnThisPage.map((m) => (
                <div
                  key={m.id}
                  className="marker-pin"
                  title={m.label || "Marker"}
                  onClick={(e) => {
                    e.stopPropagation();
                    openTaskDetail(m);
                  }}
                  style={{
                    left: `${m.x_norm * 100}%`,
                    top: `${m.y_norm * 100}%`,
                  }}
                />
              ))}
            </div>

            {numPages > 1 && (
              <div className="page-controls">
                <button
                  disabled={pageNumber <= 1}
                  onClick={() => setPageNumber((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {pageNumber} of {numPages}
                </span>
                <button
                  disabled={pageNumber >= numPages}
                  onClick={() => setPageNumber((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="no-pdf">
            <p>No PDF attached to this sheet yet.</p>
          </div>
        )}
      </div>

      {showTaskForm && (
        <div className="modal-overlay" onClick={() => setShowTaskForm(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Create Task</h3>
            <input
              type="text"
              placeholder="Title (required)"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              style={{ width: "100%", marginBottom: "10px" }}
              autoFocus
            />
            <textarea
              placeholder="Description (optional)"
              value={taskDescription}
              onChange={(e) => setTaskDescription(e.target.value)}
              style={{ width: "100%", marginBottom: "10px", minHeight: "60px" }}
            />
            <input
              type="text"
              placeholder="Type (e.g. Electrical, Plumbing)"
              value={taskType}
              onChange={(e) => setTaskType(e.target.value)}
              style={{ width: "100%", marginBottom: "10px" }}
            />
            <input
              type="text"
              placeholder="Room / Location"
              value={taskRoom}
              onChange={(e) => setTaskRoom(e.target.value)}
              style={{ width: "100%", marginBottom: "10px" }}
            />
            <label style={{ display: "block", marginBottom: "16px" }}>
              Assign to
              <select
                value={taskAssignedTo}
                onChange={(e) => setTaskAssignedTo(e.target.value)}
                style={{ width: "100%", marginTop: "6px" }}
              >
                <option value="">Unassigned</option>
                {assignees.map((a) => (
                  <option key={a.user_id} value={a.name}>
                    {a.name} ({a.role})
                  </option>
                ))}
              </select>
            </label>
            <div
              style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}
            >
              <button
                className="btn-secondary"
                onClick={() => setShowTaskForm(false)}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={handleCreateTaskAndMarker}>
                Create Task
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedTask && (
        <div className="modal-overlay" onClick={() => setSelectedTask(null)}>
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "480px", maxHeight: "90vh", overflowY: "auto" }}
          >
            <h3>
              #{selectedTask.task_number} {selectedTask.title}
            </h3>
            <p>
              <strong>Status:</strong> {selectedTask.status}
            </p>
            {selectedTask.description && <p>{selectedTask.description}</p>}
            {selectedTask.type && (
              <p>
                <strong>Type:</strong> {selectedTask.type}
              </p>
            )}
            {selectedTask.room_or_location && (
              <p>
                <strong>Location:</strong> {selectedTask.room_or_location}
              </p>
            )}
            {selectedTask.assigned_to && (
              <p>
                <strong>Assigned to:</strong> {selectedTask.assigned_to}
              </p>
            )}
            {selectedTask.status === "Closed" && selectedTask.closed_by && (
              <p>
                <strong>Closed by:</strong> {selectedTask.closed_by}
                {selectedTask.closed_at
                  ? ` (${new Date(selectedTask.closed_at).toLocaleString()})`
                  : ""}
              </p>
            )}

            {can(projectRole, "assign") && (
              <div
                style={{
                  margin: "12px 0",
                  borderTop: "1px solid #e2e8f0",
                  paddingTop: "12px",
                }}
              >
                <label
                  style={{
                    fontWeight: 600,
                    display: "block",
                    marginBottom: "6px",
                  }}
                >
                  Assigned to
                </label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <select
                    value={assignName}
                    onChange={(e) => setAssignName(e.target.value)}
                    style={{
                      flex: 1,
                      padding: "8px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                    }}
                  >
                    <option value="">Unassigned</option>
                    {assignees.map((a) => (
                      <option key={a.user_id} value={a.name}>
                        {a.name} ({a.role})
                      </option>
                    ))}
                  </select>
                  <button className="btn-secondary" onClick={saveAssignment}>
                    Save
                  </button>
                </div>
              </div>
            )}

            {can(projectRole, "uploadPhoto") && (
              <>
                <div
                  style={{
                    margin: "16px 0",
                    borderTop: "1px solid #e2e8f0",
                    paddingTop: "12px",
                  }}
                >
                  <label
                    style={{
                      fontWeight: 600,
                      display: "block",
                      marginBottom: "6px",
                    }}
                  >
                    Before photo
                  </label>
                  {selectedTask.before_image ? (
                    <img
                      src={`http://127.0.0.1:8000${selectedTask.before_image}`}
                      alt="Before"
                      style={{
                        width: "100%",
                        maxHeight: "180px",
                        objectFit: "cover",
                        borderRadius: "8px",
                        marginBottom: "8px",
                      }}
                    />
                  ) : (
                    <p
                      style={{
                        color: "#94a3b8",
                        fontSize: "13px",
                        marginBottom: "8px",
                      }}
                    >
                      No before photo yet
                    </p>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setBeforeFile(e.target.files[0])}
                    style={{ width: "100%", marginBottom: "6px" }}
                  />
                  <button
                    className="btn-secondary"
                    disabled={!beforeFile || uploading}
                    onClick={() => uploadImage("before")}
                    style={{ width: "100%" }}
                  >
                    {uploading ? "Uploading…" : "Upload Before Photo"}
                  </button>
                </div>

                <div
                  style={{
                    margin: "16px 0",
                    borderTop: "1px solid #e2e8f0",
                    paddingTop: "12px",
                  }}
                >
                  <label
                    style={{
                      fontWeight: 600,
                      display: "block",
                      marginBottom: "6px",
                    }}
                  >
                    After photo
                  </label>
                  {selectedTask.after_image ? (
                    <img
                      src={`http://127.0.0.1:8000${selectedTask.after_image}`}
                      alt="After"
                      style={{
                        width: "100%",
                        maxHeight: "180px",
                        objectFit: "cover",
                        borderRadius: "8px",
                        marginBottom: "8px",
                      }}
                    />
                  ) : (
                    <p
                      style={{
                        color: "#94a3b8",
                        fontSize: "13px",
                        marginBottom: "8px",
                      }}
                    >
                      No after photo yet
                    </p>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setAfterFile(e.target.files[0])}
                    style={{ width: "100%", marginBottom: "6px" }}
                  />
                  <button
                    className="btn-secondary"
                    disabled={!afterFile || uploading}
                    onClick={() => uploadImage("after")}
                    style={{ width: "100%" }}
                  >
                    {uploading ? "Uploading…" : "Upload After Photo"}
                  </button>
                </div>
              </>
            )}

            {!can(projectRole, "uploadPhoto") && (
              <>
                {selectedTask.before_image && (
                  <img
                    src={`http://127.0.0.1:8000${selectedTask.before_image}`}
                    alt="Before"
                    style={{
                      width: "100%",
                      maxHeight: "160px",
                      objectFit: "cover",
                      borderRadius: "8px",
                      marginTop: "12px",
                    }}
                  />
                )}
                {selectedTask.after_image && (
                  <img
                    src={`http://127.0.0.1:8000${selectedTask.after_image}`}
                    alt="After"
                    style={{
                      width: "100%",
                      maxHeight: "160px",
                      objectFit: "cover",
                      borderRadius: "8px",
                      marginTop: "12px",
                    }}
                  />
                )}
              </>
            )}

            {/* Comments */}
            <div
              style={{
                marginTop: 16,
                borderTop: "1px solid #e2e8f0",
                paddingTop: 12,
              }}
            >
              <h4 style={{ margin: "0 0 8px" }}>Comments</h4>
              {comments.length === 0 ? (
                <p style={{ color: "#94a3b8", fontSize: 13 }}>No comments yet.</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} style={{ marginBottom: 10, fontSize: 14 }}>
                    <strong>{c.author_name}</strong>{" "}
                    <small style={{ color: "#64748b" }}>
                      {c.created_at
                        ? new Date(c.created_at).toLocaleString()
                        : ""}
                    </small>
                    <div>{c.body}</div>
                  </div>
                ))
              )}
              {can(projectRole, "comment") && (
                <>
                  <textarea
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    rows={2}
                    style={{ width: "100%", marginTop: 8 }}
                    placeholder="Add a comment..."
                  />
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ marginTop: 8 }}
                    onClick={postComment}
                  >
                    Post
                  </button>
                </>
              )}
            </div>

            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
                marginTop: "16px",
                flexWrap: "wrap",
              }}
            >
              <button
                className="btn-secondary"
                onClick={() => setSelectedTask(null)}
              >
                Close
              </button>
              {can(projectRole, "deleteTask") && (
                <button
                  className="btn-secondary"
                  onClick={() => handleDeleteMarker(selectedTask.markerId)}
                >
                  Delete Marker
                </button>
              )}
              {can(projectRole, "readyForReview") &&
                selectedTask.status !== "Closed" &&
                selectedTask.status !== "Ready for Review" && (
                  <button
                    className="btn-secondary"
                    onClick={() => setTaskStatus("Ready for Review")}
                  >
                    Ready for Review
                  </button>
                )}
              {can(projectRole, "closeTask") &&
                selectedTask.status !== "Closed" && (
                  <button
                    className="btn-primary"
                    onClick={() => setTaskStatus("Closed")}
                  >
                    Mark Complete
                  </button>
                )}
            </div>
          </div>
        </div>
      )}

      {showExportModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowExportModal(false)}
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: "420px" }}
          >
            <h3>Export Report</h3>
            <p
              style={{
                color: "#64748b",
                fontSize: "14px",
                marginBottom: "16px",
              }}
            >
              Choose filters, then download the PDF.
            </p>

            <label
              style={{ display: "block", fontWeight: 600, marginBottom: "4px" }}
            >
              Status
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              style={{ width: "100%", marginBottom: "12px", padding: "8px" }}
            >
              <option value="all">All</option>
              <option value="open">Open (not completed)</option>
              <option value="completed">Completed only</option>
              <option value="Open">Open</option>
              <option value="Ready for Review">Ready for Review</option>
              <option value="Closed">Closed</option>
            </select>

            <label
              style={{ display: "block", fontWeight: 600, marginBottom: "4px" }}
            >
              Problem type
            </label>
            <input
              type="text"
              placeholder="e.g. Electrical (leave blank for all)"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              style={{ width: "100%", marginBottom: "12px", padding: "8px" }}
            />

            <label
              style={{ display: "block", fontWeight: 600, marginBottom: "4px" }}
            >
              Assigned to
            </label>
            <input
              type="text"
              placeholder="Person name (leave blank for all)"
              value={filterAssigned}
              onChange={(e) => setFilterAssigned(e.target.value)}
              style={{ width: "100%", marginBottom: "12px", padding: "8px" }}
            />

            <label
              style={{ display: "block", fontWeight: 600, marginBottom: "4px" }}
            >
              Photos
            </label>
            <select
              value={filterPhotos}
              onChange={(e) => setFilterPhotos(e.target.value)}
              style={{ width: "100%", marginBottom: "20px", padding: "8px" }}
            >
              <option value="all">All</option>
              <option value="before">Has before photo</option>
              <option value="after">Has after photo</option>
              <option value="both">Has both photos</option>
              <option value="none">No photos</option>
            </select>

            <div
              style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}
            >
              <button
                className="btn-secondary"
                onClick={() => setShowExportModal(false)}
              >
                Cancel
              </button>
              <button className="btn-primary" onClick={runExport}>
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}