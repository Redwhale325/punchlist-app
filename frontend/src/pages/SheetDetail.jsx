import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Document, Page, pdfjs } from "react-pdf";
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

  const [showTaskForm, setShowTaskForm] = useState(false);
  const [pendingClick, setPendingClick] = useState(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskType, setTaskType] = useState("");
  const [taskRoom, setTaskRoom] = useState("");

  const [selectedTask, setSelectedTask] = useState(null);
  const [evidenceFile, setEvidenceFile] = useState(null);

  useEffect(() => {
    fetch(`http://127.0.0.1:8000/sheets/${id}`)
      .then((res) => res.json())
      .then((data) => {
        setSheet(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    fetch(`http://127.0.0.1:8000/sheets/${id}/markers`)
      .then((res) => res.json())
      .then(setMarkers)
      .catch(console.error);
  }, [id]);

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

    const taskRes = await fetch(
      `http://127.0.0.1:8000/projects/${fromProjectId || sheet?.project_id}/tasks`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskTitle,
          description: taskDescription || null,
          type: taskType || null,
          room_or_location: taskRoom || null,
          sheet_id: Number(id),
        }),
      }
    );

    if (!taskRes.ok) {
      alert("Failed to create task");
      return;
    }
    const task = await taskRes.json();

    const markerRes = await fetch(`http://127.0.0.1:8000/sheets/${id}/markers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        page_number: pageNumber,
        x_norm: pendingClick.xNorm,
        y_norm: pendingClick.yNorm,
        label: taskTitle,
        task_id: task.id,
      }),
    });

    if (markerRes.ok) {
      const marker = await markerRes.json();
      setMarkers((prev) => [...prev, marker]);
    }

    setShowTaskForm(false);
    setPlacingMarker(false);
    setPendingClick(null);
    setTaskTitle("");
    setTaskDescription("");
    setTaskType("");
    setTaskRoom("");
  };

  const openTaskDetail = async (marker) => {
    if (!marker.task_id) {
      alert("This marker has no linked task.");
      return;
    }
    const res = await fetch(`http://127.0.0.1:8000/projects/${fromProjectId || sheet?.project_id}/tasks`);
    const tasks = await res.json();
    const task = tasks.find((t) => t.id === marker.task_id);
    if (task) {
      setSelectedTask({ ...task, markerId: marker.id });
    }
  };

  const markComplete = async () => {
    if (!selectedTask) return;
    const formData = new FormData();
    formData.append("status", "Closed");

    const res = await fetch(`http://127.0.0.1:8000/tasks/${selectedTask.id}`, {
      method: "PATCH",
      body: formData,
    });

    if (res.ok) {
      if (evidenceFile) {
        const evidenceForm = new FormData();
        evidenceForm.append("file", evidenceFile);
        await fetch(`http://127.0.0.1:8000/tasks/${selectedTask.id}/evidence`, {
          method: "POST",
          body: evidenceForm,
        });
      }
      setSelectedTask(null);
      setEvidenceFile(null);
      alert("Task marked complete.");
    } else {
      alert("Failed to update task");
    }
  };

  const handleDeleteMarker = async (markerId) => {
    if (!window.confirm("Delete this marker and its task?")) return;

    await fetch(`http://127.0.0.1:8000/markers/${markerId}`, { method: "DELETE" });

    if (selectedTask?.id) {
      await fetch(`http://127.0.0.1:8000/tasks/${selectedTask.id}`, { method: "DELETE" });
    }

    setMarkers((prev) => prev.filter((m) => m.id !== markerId));
    setSelectedTask(null);
  };

  const handleExportReport = () => {
    const projectId = fromProjectId || sheet?.project_id;
    if (projectId) {
      window.open(`http://127.0.0.1:8000/projects/${projectId}/report`, "_blank");
    } else {
      alert("No project linked to this sheet");
    }
    setMenuOpen(false);
  };

  if (loading) return <div className="loading">Loading sheet...</div>;
  if (!sheet) return <div className="loading">Sheet not found</div>;

  const markersOnThisPage = markers.filter((m) => m.page_number === pageNumber);

  return (
    <div className="sheet-detail">
      <header className="sheet-header">
        <button
          className="back-btn"
          onClick={() => navigate(fromProjectId ? `/projects/${fromProjectId}` : "/")}
        >
          ← Back
        </button>
        <h1>{sheet.name}</h1>
        <div className="header-actions">
          <button
            className={placingMarker ? "btn-primary" : "btn-secondary"}
            onClick={() => setPlacingMarker((p) => !p)}
          >
            {placingMarker ? "Click on the drawing to place..." : "+ Add Marker"}
          </button>
          <button className="btn-secondary" onClick={() => setMenuOpen(!menuOpen)}>
            ⋮ Menu
          </button>
          {menuOpen && (
            <div className="popup-menu">
              <button onClick={() => alert("Coming soon")}>+ New Page</button>
              <button onClick={() => alert("Coming soon")}>Insert PDF</button>
              <button onClick={handleExportReport}>Export Report</button>
              <button onClick={() => setMenuOpen(false)}>Close</button>
            </div>
          )}
        </div>
      </header>

      <div className="pdf-container">
        {sheet.pdf_path ? (
          <>
            <div ref={pageWrapperRef} style={{ position: "relative", display: "inline-block" }}>
              <Document
                file={`http://127.0.0.1:8000${sheet.pdf_path}`}
                onLoadSuccess={({ numPages }) => setNumPages(numPages)}
              >
                <Page pageNumber={pageNumber} width={900} />
              </Document>

              {placingMarker && (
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
                <button disabled={pageNumber <= 1} onClick={() => setPageNumber((p) => p - 1)}>
                  Previous
                </button>
                <span>Page {pageNumber} of {numPages}</span>
                <button disabled={pageNumber >= numPages} onClick={() => setPageNumber((p) => p + 1)}>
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
              placeholder="Type (e.g. Electrical)"
              value={taskType}
              onChange={(e) => setTaskType(e.target.value)}
              style={{ width: "100%", marginBottom: "10px" }}
            />
            <input
              type="text"
              placeholder="Room / Location"
              value={taskRoom}
              onChange={(e) => setTaskRoom(e.target.value)}
              style={{ width: "100%", marginBottom: "16px" }}
            />
            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-secondary" onClick={() => setShowTaskForm(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleCreateTaskAndMarker}>Create Task</button>
            </div>
          </div>
        </div>
      )}

      {selectedTask && (
        <div className="modal-overlay" onClick={() => setSelectedTask(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>#{selectedTask.task_number} {selectedTask.title}</h3>
            <p><strong>Status:</strong> {selectedTask.status}</p>
            {selectedTask.description && <p>{selectedTask.description}</p>}
            {selectedTask.type && <p><strong>Type:</strong> {selectedTask.type}</p>}
            {selectedTask.room_or_location && <p><strong>Location:</strong> {selectedTask.room_or_location}</p>}

            <div style={{ margin: "16px 0" }}>
              <label>Upload evidence (optional)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setEvidenceFile(e.target.files[0])}
                style={{ width: "100%", marginTop: "6px" }}
              />
            </div>

            <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
              <button className="btn-secondary" onClick={() => setSelectedTask(null)}>Close</button>
              <button className="btn-secondary" onClick={() => handleDeleteMarker(selectedTask.markerId)}>
                Delete Marker
              </button>
              <button className="btn-primary" onClick={markComplete}>
                Mark Complete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}