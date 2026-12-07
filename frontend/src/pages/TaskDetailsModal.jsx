import { useState, useEffect } from "react";
import { authHeaders, can } from "../auth";
import { BASE_URL } from "../api/client";
import "./SheetDetail.css";

export default function TaskDetailsModal({
    taskId, markerId = null, projectRole, assignees = [],
    onClose, onTaskUpdated, onDeleteMarker, onViewDrawing
}) {
    const [selectedTask, setSelectedTask] = useState(null);
    const [assignName, setAssignName] = useState("");
    const [beforeFile, setBeforeFile] = useState(null);
    const [afterFile, setAfterFile] = useState(null);
    const [uploading, setUploading] = useState(false);

    const [comments, setComments] = useState([]);
    const [commentBody, setCommentBody] = useState("");

    const [loadError, setLoadError] = useState("");
    const [isEditing, setIsEditing] = useState(false);
    const [savingDetails, setSavingDetails] = useState(false);
    const [editError, setEditError] = useState("");

    const [editForm, setEditForm] = useState({
        title: "",
        description: "",
        type: "",
        room_or_location: "",
    });

    useEffect(() => {
        let active = true;
        setSelectedTask(null);
        setLoadError("");
        setIsEditing(false);
        setEditError("");
        setSavingDetails(false);
        setComments([]);
        setCommentBody("");
        setBeforeFile(null);
        setAfterFile(null);
        fetch(`${BASE_URL}/tasks/${taskId}`, { headers: authHeaders() })
            .then((res) => {
                if (!res.ok) throw new Error("Failed to load task");
                return res.json();
            })
            .then((task) => {
                if (!active) return;
                setSelectedTask({ ...task, markerId });
                setAssignName(task.assigned_to || "");
                return fetch(`${BASE_URL}/tasks/${taskId}/comments`, { headers: authHeaders() })
                    .then((res) => res.ok ? res.json() : [])
                    .then((data) => { if (active) setComments(data); })
                    .catch(() => { if (active) setComments([]); });
            })
            .catch((err) => { if (active) setLoadError(err.message); });
        return () => { active = false; };
    }, [taskId, markerId]);

    const loadComments = (taskId) => {
        fetch(`${BASE_URL}/tasks/${taskId}/comments`, {
            headers: authHeaders(),
        })
            .then((r) => (r.ok ? r.json() : []))
            .then(setComments)
            .catch(() => setComments([]));
    };

    const startEditing = () => {
        if (!selectedTask?.can_edit_details) return;

        setEditForm({
            title: selectedTask.title || "",
            description: selectedTask.description || "",
            type: selectedTask.type || "",
            room_or_location: selectedTask.room_or_location || "",
        });

        setEditError("");
        setIsEditing(true);
    };

    const cancelEditing = () => {
        if (savingDetails) return;

        setEditError("");
        setIsEditing(false);
    };

    const saveTaskDetails = async () => {
        if (!selectedTask?.can_edit_details || savingDetails) return;

        setEditError("");

        if (!editForm.title.trim()) {
            setEditError("Task title is required.");
            return;
        }

        if (!editForm.room_or_location.trim()) {
            setEditError("Room/Location is required.");
            return;
        }

        setSavingDetails(true);

        try {
            const res = await fetch(
                `${BASE_URL}/tasks/${selectedTask.id}/details`,
                {
                    method: "PATCH",
                    headers: authHeaders(true),
                    body: JSON.stringify({
                        title: editForm.title.trim(),
                        description: editForm.description.trim(),
                        type: editForm.type.trim(),
                        room_or_location: editForm.room_or_location.trim(),
                    }),
                }
            );

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(
                    typeof err.detail === "string"
                        ? err.detail
                        : "Failed to save task details."
                );
            }

            const updated = await res.json();

            setSelectedTask((prev) => ({
                ...prev,
                ...updated,
            }));

            setIsEditing(false);
            onTaskUpdated?.(updated);

        } catch (err) {
            setEditError(
                err.message || "Failed to save task details."
            );
        } finally {
            setSavingDetails(false);
        }
    };

    const saveAssignment = async () => {
        if (!selectedTask) return;
        const formData = new FormData();
        formData.append("assigned_to", assignName);
        const res = await fetch(
            `${BASE_URL}/tasks/${selectedTask.id}`,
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
            onTaskUpdated?.(updated);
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
            `${BASE_URL}/tasks/${selectedTask.id}`,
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
            onTaskUpdated?.(updated);
            if (status === "Closed") {
                onClose();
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
                ? `${BASE_URL}/tasks/${selectedTask.id}/before-image`
                : `${BASE_URL}/tasks/${selectedTask.id}/after-image`;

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

            onTaskUpdated?.();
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
            `${BASE_URL}/tasks/${selectedTask.id}/comments`,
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

    if (!selectedTask) {
        return (
            <div className="modal-overlay" onClick={onClose}>
                <div className="modal" onClick={(e) => e.stopPropagation()}>
                    <p role={loadError ? "alert" : "status"}>{loadError || "Loading task..."}</p>
                    <button className="btn-secondary" onClick={onClose}>Close</button>
                </div>
            </div>
        );
    }

    return (
        <div
            className="modal-overlay"
            onClick={isEditing ? undefined : onClose}
        >
            <div
                className="modal"
                onClick={(e) => e.stopPropagation()}
                style={{ maxWidth: "480px", maxHeight: "90vh", overflowY: "auto" }}
            >
                <h3>
                    {isEditing
                        ? `Edit Task #${selectedTask.task_number}`
                        : `#${selectedTask.task_number} ${selectedTask.title}`}
                </h3>

                <p>
                    <strong>Status:</strong> {selectedTask.status}
                </p>

                {isEditing ? (
                    <div style={{ margin: "12px 0" }}>

                        {editError && (
                            <p
                                role="alert"
                                style={{
                                    color: "#dc2626",
                                    fontSize: "14px",
                                    marginBottom: "12px",
                                }}
                            >
                                {editError}
                            </p>
                        )}

                        <label htmlFor="edit-task-title">
                            Task Title *
                        </label>
                        <input
                            id="edit-task-title"
                            type="text"
                            value={editForm.title}
                            onChange={(e) =>
                                setEditForm((prev) => ({
                                    ...prev,
                                    title: e.target.value,
                                }))
                            }
                            disabled={savingDetails}
                            autoFocus
                            required
                            style={{
                                width: "100%",
                                boxSizing: "border-box",
                                marginBottom: "12px",
                            }}
                        />

                        <label htmlFor="edit-task-description">
                            Description
                        </label>
                        <textarea
                            id="edit-task-description"
                            value={editForm.description}
                            onChange={(e) =>
                                setEditForm((prev) => ({
                                    ...prev,
                                    description: e.target.value,
                                }))
                            }
                            disabled={savingDetails}
                            rows={3}
                            style={{
                                width: "100%",
                                boxSizing: "border-box",
                                marginBottom: "12px",
                            }}
                        />

                        <label htmlFor="edit-task-type">
                            Type
                        </label>
                        <input
                            id="edit-task-type"
                            type="text"
                            value={editForm.type}
                            onChange={(e) =>
                                setEditForm((prev) => ({
                                    ...prev,
                                    type: e.target.value,
                                }))
                            }
                            disabled={savingDetails}
                            style={{
                                width: "100%",
                                boxSizing: "border-box",
                                marginBottom: "12px",
                            }}
                        />

                        <label htmlFor="edit-task-location">
                            Room/Location *
                        </label>
                        <input
                            id="edit-task-location"
                            type="text"
                            value={editForm.room_or_location}
                            onChange={(e) =>
                                setEditForm((prev) => ({
                                    ...prev,
                                    room_or_location: e.target.value,
                                }))
                            }
                            disabled={savingDetails}
                            required
                            style={{
                                width: "100%",
                                boxSizing: "border-box",
                                marginBottom: "12px",
                            }}
                        />

                        <div
                            style={{
                                display: "flex",
                                justifyContent: "flex-end",
                                gap: "8px",
                                marginTop: "8px",
                            }}
                        >
                            <button
                                type="button"
                                className="btn-secondary"
                                onClick={cancelEditing}
                                disabled={savingDetails}
                            >
                                Cancel
                            </button>

                            <button
                                type="button"
                                className="btn-primary"
                                onClick={saveTaskDetails}
                                disabled={savingDetails}
                            >
                                {savingDetails ? "Saving..." : "Save Changes"}
                            </button>
                        </div>
                    </div>
                ) : (
                    <>
                        {selectedTask.description && (
                            <p>{selectedTask.description}</p>
                        )}

                        {selectedTask.type && (
                            <p>
                                <strong>Type:</strong> {selectedTask.type}
                            </p>
                        )}

                        {selectedTask.room_or_location && (
                            <p>
                                <strong>Location:</strong>{" "}
                                {selectedTask.room_or_location}
                            </p>
                        )}

                        {selectedTask.can_edit_details && (
                            <div style={{ margin: "12px 0" }}>
                                <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={startEditing}
                                >
                                    Edit Task
                                </button>
                            </div>
                        )}
                    </>
                )}

                {!isEditing && (
                    <>

                        {onViewDrawing && (
                            <div style={{ margin: "12px 0" }}>
                                <button
                                    type="button"
                                    className="btn-secondary"
                                    disabled={!selectedTask.sheet_id}
                                    onClick={() =>
                                        onViewDrawing(selectedTask.sheet_id, selectedTask.id)
                                    }
                                >
                                    View Drawing
                                </button>

                                {!selectedTask.sheet_id && (
                                    <p style={{ fontSize: "13px", color: "#64748b" }}>
                                        No drawing sheet associated with this task.
                                    </p>
                                )}
                            </div>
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
                                            src={`${BASE_URL}${selectedTask.before_image}`}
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
                                            src={`${BASE_URL}${selectedTask.after_image}`}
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
                                        src={`${BASE_URL}${selectedTask.before_image}`}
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
                                        src={`${BASE_URL}${selectedTask.after_image}`}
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
                                onClick={onClose}
                            >
                                Close
                            </button>
                            {markerId != null && onDeleteMarker && can(projectRole, "deleteTask") && (
                                <button
                                    className="btn-secondary"
                                    onClick={() => onDeleteMarker(markerId, selectedTask.id)}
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
                    </>
                )}
            </div>
        </div>
    );
}
