import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { Document, Page, pdfjs } from "react-pdf";
import { authHeaders, can, canDeleteOwnedRecord, getAssignableUsers } from "../auth";
import { BASE_URL } from "../api/client";
import "./SheetDetail.css";
import TaskDetailsModal from "./TaskDetailsModal";
import AssigneeSelector from "./AssigneeSelector";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export default function SheetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const fromProjectId = location.state?.fromProjectId;
  const targetTaskId = location.state?.targetTaskId;

  const [sheet, setSheet] = useState(null);
  const [numPages, setNumPages] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [markers, setMarkers] = useState([]);
  const [placingMarker, setPlacingMarker] = useState(false);
  const [targetMarkerId, setTargetMarkerId] = useState(null);

  const pageWrapperRef = useRef(null);
  const targetMarkerRef = useRef(null);
  const hasScrolledToMarker = useRef(false);
  const [renderedPage, setRenderedPage] = useState(null);

  const [projectRole, setProjectRole] = useState(null);
  const [assignees, setAssignees] = useState([]);

  const [showTaskForm, setShowTaskForm] = useState(false);
  const [pendingClick, setPendingClick] = useState(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskType, setTaskType] = useState("");
  const [taskRoom, setTaskRoom] = useState("");
  const [taskAssigneeIds, setTaskAssigneeIds] = useState([]);
  const [taskFormError, setTaskFormError] = useState("");

  const [taskMode, setTaskMode] = useState("new");
  const [eligibleTasks, setEligibleTasks] = useState([]);
  const [existingTaskId, setExistingTaskId] = useState("");
  const [loadingEligibleTasks, setLoadingEligibleTasks] = useState(false);
  const [eligibleTasksError, setEligibleTasksError] = useState("");
  const [linkingMarker, setLinkingMarker] = useState(false);

  const [markerToDelete, setMarkerToDelete] = useState(null);
  const [deletingMarker, setDeletingMarker] = useState(false);
  const [deleteMarkerError, setDeleteMarkerError] = useState("");

  const [selectedTask, setSelectedTask] = useState(null);

  const [showExportModal, setShowExportModal] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("");
  const [filterAssigned, setFilterAssigned] = useState("all");
  const [filterPhotos, setFilterPhotos] = useState("all");
  const [filterDrawing, setFilterDrawing] = useState("all");
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");

  const projectId = fromProjectId || sheet?.project_id;

  useEffect(() => {
    fetch(`${BASE_URL}/sheets/${id}`, {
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
    let active = true;

    setMarkers([]);
    setTargetMarkerId(null);
    setPageNumber(1);
    setRenderedPage(null);
    hasScrolledToMarker.current = false;

    fetch(`${BASE_URL}/sheets/${id}/markers`, {
      headers: authHeaders(),
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load markers");
        return res.json();
      })
      .then((data) => {
        if (!active) return;

        setMarkers(data);

        if (targetTaskId != null) {
          const targetMarker = data.find(
            (marker) =>
              marker.task_id != null &&
              String(marker.task_id) === String(targetTaskId)
          );

          if (targetMarker) {
            setPageNumber(targetMarker.page_number);
            setTargetMarkerId(targetMarker.id);
          }
        }
      })
      .catch(console.error);

    return () => {
      active = false;
    };
  }, [id, targetTaskId]);

  useEffect(() => {
    if (!projectId) return;
    fetch(`${BASE_URL}/projects/${projectId}/my-role`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setProjectRole(d?.role || null))
      .catch(() => setProjectRole(null));

    fetch(`${BASE_URL}/projects/${projectId}/assignees`, {
      headers: authHeaders(),
    })
      .then((r) => (r.ok ? r.json() : []))
      .then(setAssignees)
      .catch(() => setAssignees([]));
  }, [projectId]);

  useEffect(() => {
    if (!showTaskForm || taskMode !== "existing") return;

    let active = true;

    setLoadingEligibleTasks(true);
    setEligibleTasksError("");
    setEligibleTasks([]);
    setExistingTaskId("");

    fetch(`${BASE_URL}/sheets/${id}/eligible-tasks`, {
      headers: authHeaders(),
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error("Failed to load existing tasks.");
        }
        return res.json();
      })
      .then((data) => {
        if (active) setEligibleTasks(data);
      })
      .catch((err) => {
        if (active) setEligibleTasksError(err.message);
      })
      .finally(() => {
        if (active) setLoadingEligibleTasks(false);
      });

    return () => {
      active = false;
    };
  }, [id, showTaskForm, taskMode]);

  const handlePageClick = (e) => {
    if (!placingMarker || !pageWrapperRef.current) return;
    const rect = pageWrapperRef.current.getBoundingClientRect();
    setPendingClick({
      xNorm: (e.clientX - rect.left) / rect.width,
      yNorm: (e.clientY - rect.top) / rect.height,
      pageNumber: pageNumber,
    });
    setTaskMode("new");
    setTaskFormError("");
    setShowTaskForm(true);
  };

  const handleCloseTaskForm = () => {
    setShowTaskForm(false);
    setPlacingMarker(false);
    setPendingClick(null);
    setTaskTitle("");
    setTaskDescription("");
    setTaskType("");
    setTaskRoom("");
    setTaskAssigneeIds([]);
    setTaskFormError("");

    setTaskMode("new");
    setEligibleTasks([]);
    setExistingTaskId("");
    setLoadingEligibleTasks(false);
    setEligibleTasksError("");
  };


  const handleCreateTaskAndMarker = async () => {
    setTaskFormError("");

    if (!taskTitle.trim()) {
      setTaskFormError("Task title is required.");
      return;
    }

    if (!taskRoom.trim()) {
      setTaskFormError("Room/Location is required.");
      return;
    }

    if (!pendingClick) {
      setTaskFormError("Please select a marker location on the drawing.");
      return;
    }

    const pid = fromProjectId || sheet?.project_id;

    if (!pid) {
      setTaskFormError("No project linked");
      return;
    }

    const taskRes = await fetch(
      `${BASE_URL}/projects/${pid}/tasks`,
      {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          title: taskTitle,
          description: taskDescription || null,
          type: taskType || null,
          room_or_location: taskRoom.trim(),
          sheet_id: Number(id),
          assignee_ids: taskAssigneeIds,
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
      `${BASE_URL}/sheets/${id}/markers`,
      {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({
          page_number: pendingClick.pageNumber,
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

    handleCloseTaskForm();
  };


  const handleLinkExistingTask = async () => {
    if (linkingMarker) return;

    setTaskFormError("");

    if (!pendingClick) {
      setTaskFormError(
        "Please select a marker location on the drawing."
      );
      return;
    }

    if (!existingTaskId) {
      setTaskFormError("Please select an existing task.");
      return;
    }

    const task = eligibleTasks.find(
      (t) => String(t.id) === String(existingTaskId)
    );

    if (!task) {
      setTaskFormError("The selected task is not available.");
      return;
    }

    setLinkingMarker(true);

    try {
      const res = await fetch(
        `${BASE_URL}/sheets/${id}/markers`,
        {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({
            page_number: pendingClick.pageNumber,
            x_norm: pendingClick.xNorm,
            y_norm: pendingClick.yNorm,
            label: task.title,
            task_id: task.id,
          }),
        }
      );

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));

        throw new Error(
          typeof err.detail === "string"
            ? err.detail
            : "Failed to link marker."
        );
      }

      const marker = await res.json();

      setMarkers((prev) => [...prev, marker]);

      handleCloseTaskForm();

    } catch (err) {
      setTaskFormError(
        err.message || "Failed to link marker."
      );
    } finally {
      setLinkingMarker(false);
    }
  };

  const openTaskDetail = (marker) => {
    if (!marker.task_id) {
      alert("This marker has no linked task.");
      return;
    }

    setSelectedTask({
      id: marker.task_id,
      markerId: marker.id,
    });
  };

  const handleDeleteMarker = (markerId, taskId, taskCreatorId) => {
    const marker = markers.find((m) => m.id === markerId);

    if (
      !marker ||
      !canDeleteOwnedRecord(
        projectRole,
        marker.created_by_user_id
      )
    ) {
      return;
    }

    const canDeleteAssociatedTask =
      taskId != null &&
      canDeleteOwnedRecord(projectRole, taskCreatorId) &&
      markers
        .filter((m) => m.task_id === taskId)
        .every((m) =>
          canDeleteOwnedRecord(
            projectRole,
            m.created_by_user_id
          )
        );

    setDeleteMarkerError("");

    setMarkerToDelete({
      markerId,
      taskId,
      canDeleteAssociatedTask,
    });
  };

  const handleCancelMarkerDeletion = () => {
    if (deletingMarker) return;

    setMarkerToDelete(null);
    setDeleteMarkerError("");
  };

  const handleConfirmMarkerDeletion = async (deleteTask = false) => {
    if (!markerToDelete || deletingMarker) return;

    const { markerId, taskId, canDeleteAssociatedTask } = markerToDelete;
    if (deleteTask && !canDeleteAssociatedTask) {
      setDeleteMarkerError(
        "You do not have permission to delete this task."
      );
      return;
    }

    if (deleteTask && !taskId) {
      setDeleteMarkerError("This marker has no associated task.");
      return;
    }

    if (deleteTask) {
      const confirmed = window.confirm(
        "Permanently delete this marker and its associated task? " +
        "This action cannot be undone."
      );

      if (!confirmed) return;
    }

    setDeletingMarker(true);
    setDeleteMarkerError("");

    try {
      const endpoint = deleteTask
        ? `${BASE_URL}/tasks/${taskId}`
        : `${BASE_URL}/markers/${markerId}`;

      const res = await fetch(endpoint, {
        method: "DELETE",
        headers: authHeaders(),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));

        throw new Error(
          typeof err.detail === "string"
            ? err.detail
            : "Deletion failed."
        );
      }

      setMarkers((prev) =>
        prev.filter((m) =>
          deleteTask
            ? m.task_id !== taskId
            : m.id !== markerId
        )
      );

      setSelectedTask(null);
      setMarkerToDelete(null);

    } catch (err) {
      setDeleteMarkerError(
        err.message || "Deletion failed. Please try again."
      );
    } finally {
      setDeletingMarker(false);
    }
  };

  const handleExportReport = () => {
    setMenuOpen(false);
    setShowExportModal(true);
  };

  const exportMarkup = async () => {
    setMenuOpen(false);
    const res = await fetch(
      `${BASE_URL}/sheets/${id}/export-markup?page=${pageNumber}`,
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

    if (
      filterStartDate &&
      filterEndDate &&
      filterEndDate < filterStartDate
    ) {
      alert("End date cannot be before start date.");
      return;
    }

    const params = new URLSearchParams();

    if (filterStatus && filterStatus !== "all") {
      params.set("status", filterStatus);
    }

    if (filterType.trim()) {
      params.set("type", filterType.trim());
    }

    if (filterAssigned && filterAssigned !== "all") {
      params.set("assignee_id", filterAssigned);
    }

    if (filterPhotos && filterPhotos !== "all") {
      params.set("photos", filterPhotos);
    }

    if (filterDrawing === "current") {
      params.set("sheet_id", id);
    }

    if (filterStartDate) {
      params.set("start_date", filterStartDate);
    }

    if (filterEndDate) {
      params.set("end_date", filterEndDate);
    }

    const qs = params.toString();
    const url = `${BASE_URL}/projects/${pid}/report${qs ? `?${qs}` : ""}`;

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

  useEffect(() => {
    if (numPages == null) return;

    if (
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      pageNumber > numPages
    ) {
      setPageNumber(1);
      setTargetMarkerId(null);
    }
  }, [numPages, pageNumber]);

  useEffect(() => {
    if (
      targetMarkerId == null ||
      renderedPage !== pageNumber ||
      !targetMarkerRef.current ||
      hasScrolledToMarker.current
    ) {
      return;
    }

    targetMarkerRef.current.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "center",
    });

    hasScrolledToMarker.current = true;
  }, [targetMarkerId, renderedPage, pageNumber]);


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
                file={`${BASE_URL}${sheet.pdf_path}`}
                onLoadSuccess={({ numPages }) => setNumPages(numPages)}
              >
                <Page
                  pageNumber={pageNumber}
                  width={900}
                  onRenderSuccess={(page) => {
                    setRenderedPage(page.pageNumber);
                  }}
                />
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
                  ref={m.id === targetMarkerId ? targetMarkerRef : null}
                  className="marker-pin"
                  title={m.label || "Marker"}
                  onClick={(e) => {
                    e.stopPropagation();
                    openTaskDetail(m);
                  }}
                  style={{
                    left: `${m.x_norm * 100}%`,
                    top: `${m.y_norm * 100}%`,
                    ...(m.id === targetMarkerId
                      ? {
                        outline: "3px solid #f59e0b",
                        outlineOffset: "4px",
                        boxShadow: "0 0 0 8px rgba(245, 158, 11, 0.25)",
                        zIndex: 5,
                      }
                      : {}),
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
        <div
          className="modal-overlay"
          onClick={linkingMarker ? undefined : handleCloseTaskForm}
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Add Marker</h3>

            <div
              style={{
                display: "flex",
                gap: "10px",
                marginBottom: "16px",
              }}
            >
              <button
                className={
                  taskMode === "new" ? "btn-primary" : "btn-secondary"
                }
                disabled={linkingMarker}
                onClick={() => {
                  setTaskMode("new");
                  setTaskFormError("");
                }}
                style={{ flex: 1 }}
              >
                Create New Task
              </button>

              <button
                className={
                  taskMode === "existing" ? "btn-primary" : "btn-secondary"
                }
                disabled={linkingMarker}
                onClick={() => {
                  setTaskMode("existing");
                  setTaskFormError("");
                }}
                style={{ flex: 1 }}
              >
                Link Existing Task
              </button>
            </div>

            {taskFormError && (
              <p
                role="alert"
                style={{ color: "#dc2626", marginBottom: "12px" }}
              >
                {taskFormError}
              </p>
            )}

            {taskMode === "new" ? (
              <>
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
                  style={{
                    width: "100%",
                    marginBottom: "10px",
                    minHeight: "60px",
                  }}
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
                  placeholder="Room/Location (required)"
                  value={taskRoom}
                  onChange={(e) => setTaskRoom(e.target.value)}
                  style={{ width: "100%", marginBottom: "10px" }}
                />

                {can(projectRole, "assign") && (
                  <AssigneeSelector
                    assignees={getAssignableUsers(projectRole, assignees)}
                    selectedIds={taskAssigneeIds}
                    onChange={setTaskAssigneeIds}
                    label="Assign to (optional)"
                  />
                )}
              </>
            ) : (
              <>
                <p style={{ marginBottom: "12px", fontSize: "14px" }}>
                  Select an existing task associated with this drawing.
                  Only tasks without markers are available.
                </p>

                {loadingEligibleTasks ? (
                  <p>Loading existing tasks...</p>
                ) : eligibleTasksError ? (
                  <p role="alert" style={{ color: "#dc2626" }}>
                    {eligibleTasksError}
                  </p>
                ) : eligibleTasks.length === 0 ? (
                  <p>No eligible tasks are available for this drawing.</p>
                ) : (
                  <label
                    style={{ display: "block", marginBottom: "16px" }}
                  >
                    Existing task

                    <select
                      value={existingTaskId}
                      disabled={linkingMarker}
                      onChange={(e) => {
                        setExistingTaskId(e.target.value);
                        setTaskFormError("");
                      }}
                      style={{ width: "100%", marginTop: "6px" }}
                    >
                      <option value="">Select a task</option>

                      {eligibleTasks.map((task) => (
                        <option key={task.id} value={task.id}>
                          #{task.task_number} - {task.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <p style={{ fontSize: "13px", marginBottom: "16px" }}>
                  Linking a marker will not change the existing task's
                  information, assignment, status, photos or comments.
                </p>
              </>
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
                disabled={linkingMarker}
                onClick={handleCloseTaskForm}
              >
                Cancel
              </button>

              {taskMode === "new" ? (
                <button
                  className="btn-primary"
                  onClick={handleCreateTaskAndMarker}
                >
                  Create Task
                </button>
              ) : (
                <button
                  className="btn-primary"
                  onClick={handleLinkExistingTask}
                  disabled={
                    linkingMarker ||
                    loadingEligibleTasks ||
                    !!eligibleTasksError ||
                    !existingTaskId
                  }
                >
                  {linkingMarker ? "Linking..." : "Link Marker"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {markerToDelete && (
        <div
          className="modal-overlay"
          style={{ zIndex: 9999 }}
          onClick={
            deletingMarker ? undefined : handleCancelMarkerDeletion
          }
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Delete Marker</h3>

            <p style={{ marginBottom: "16px" }}>
              What would you like to remove?
            </p>

            {deleteMarkerError && (
              <p
                role="alert"
                style={{
                  color: "#dc2626",
                  marginBottom: "12px",
                }}
              >
                {deleteMarkerError}
              </p>
            )}

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <button
                className="btn-secondary"
                disabled={deletingMarker}
                onClick={() => handleConfirmMarkerDeletion(false)}
              >
                Remove Marker Only
              </button>

              <p style={{ fontSize: "13px", marginBottom: "10px" }}>
                Remove the marker from the drawing while keeping
                the task, photos, comments, assignment and status.
                You can attach another marker to this task later.
              </p>

              {markerToDelete.canDeleteAssociatedTask && (
                <>
                  <button
                    className="btn-primary"
                    disabled={deletingMarker}
                    onClick={() => handleConfirmMarkerDeletion(true)}
                    style={{
                      backgroundColor: "#dc2626",
                      color: "#ffffff",
                    }}
                  >
                    Delete Marker and Task
                  </button>

                  <p style={{ fontSize: "13px", marginBottom: "10px" }}>
                    Permanently delete the marker and its associated
                    task information. This action cannot be undone.
                  </p>
                </>
              )}

              {deletingMarker && (
                <p role="status">Deleting...</p>
              )}

              <button
                className="btn-secondary"
                disabled={deletingMarker}
                onClick={handleCancelMarkerDeletion}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}


      {selectedTask && (
        <TaskDetailsModal
          key={selectedTask.id}
          taskId={selectedTask.id}
          markerId={selectedTask.markerId}
          projectRole={projectRole}
          assignees={assignees}
          onClose={() => setSelectedTask(null)}
          onDeleteMarker={handleDeleteMarker}
          canDeleteCurrentMarker={markers.some(
            (m) =>
              m.id === selectedTask.markerId &&
              canDeleteOwnedRecord(
                projectRole,
                m.created_by_user_id
              )
          )}
        />
      )}

      {showExportModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowExportModal(false)}
        >
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: "420px",
              maxHeight: "85vh",
              overflowY: "auto"
            }}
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
            <select
              value={filterAssigned}
              onChange={(e) => setFilterAssigned(e.target.value)}
              style={{
                width: "100%",
                marginBottom: "12px",
                padding: "8px"
              }}
            >
              <option value="all">All assignees</option>

              {assignees.map((a) => (
                <option key={a.user_id} value={a.user_id}>
                  {a.name} ({a.role})
                </option>
              ))}
            </select>

            <label
              style={{
                display: "block",
                fontWeight: 600,
                marginBottom: "4px"
              }}
            >
              Drawing
            </label>

            <select
              value={filterDrawing}
              onChange={(e) => setFilterDrawing(e.target.value)}
              style={{
                width: "100%",
                marginBottom: "12px",
                padding: "8px"
              }}
            >
              <option value="all">All drawings</option>
              <option value="current">Current drawing only</option>
            </select>

            <label
              style={{
                display: "block",
                fontWeight: 600,
                marginBottom: "4px"
              }}
            >
              Task creation date
            </label>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                marginBottom: "12px"
              }}
            >
              <div style={{ flex: "1 1 140px", minWidth: 0 }}>
                <label style={{ fontSize: "12px" }}>
                  Start date
                </label>

                <input
                  type="date"
                  value={filterStartDate}
                  onChange={(e) => setFilterStartDate(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px",
                    boxSizing: "border-box"
                  }}
                />
              </div>

              <div style={{ flex: "1 1 140px", minWidth: 0 }}>
                <label style={{ fontSize: "12px" }}>
                  End date
                </label>

                <input
                  type="date"
                  value={filterEndDate}
                  onChange={(e) => setFilterEndDate(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px",
                    boxSizing: "border-box"
                  }}
                />
              </div>
            </div>

            <label
              style={{
                display: "block",
                fontWeight: 600,
                marginBottom: "4px"
              }}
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
      )
      }
    </div >
  );
}