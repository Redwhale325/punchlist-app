import { useState, useEffect } from "react";
import { authHeaders, can, canDeleteOwnedRecord, getUserId } from "../auth";
import { BASE_URL } from "../api/client";
import "./SheetDetail.css";
import AssigneeSelector from "./AssigneeSelector";

export default function TaskDetailsModal({
    taskId, markerId = null, projectRole, assignees = [],
    onClose, onTaskUpdated, onDeleteMarker, onViewDrawing, canDeleteCurrentMarker = false
}) {
    const [selectedTask, setSelectedTask] = useState(null);
    const [deletingTask, setDeletingTask] = useState(false);
    const [deleteTaskError, setDeleteTaskError] = useState("");
    const [selectedAssigneeIds, setSelectedAssigneeIds] = useState([]);
    const [savingAssignment, setSavingAssignment] = useState(false);
    const [assignmentError, setAssignmentError] = useState("");
    const [beforeFile, setBeforeFile] = useState(null);
    const [afterFile, setAfterFile] = useState(null);
    const [uploading, setUploading] = useState(false);

    const [comments, setComments] = useState([]);
    const [commentBody, setCommentBody] = useState("");
    const [deletingCommentId, setDeletingCommentId] = useState(null);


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
        setSelectedAssigneeIds([]);
        setSavingAssignment(false);
        setAssignmentError("");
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
                setSelectedAssigneeIds(
                    (task.assignees || []).map((user) => Number(user.user_id))
                );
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

    const handleDeleteTask = async () => {
        if (
            !selectedTask ||
            deletingTask ||
            selectedTask.has_marker !== false ||
            !canDeleteOwnedRecord(
                projectRole,
                selectedTask.created_by_user_id
            )
        ) {
            return;
        }

        const confirmed = window.confirm(
            "Permanently delete this task and its associated information? " +
            "This action cannot be undone."
        );

        if (!confirmed) return;

        setDeletingTask(true);
        setDeleteTaskError("");

        try {
            const res = await fetch(
                `${BASE_URL}/tasks/${selectedTask.id}`,
                {
                    method: "DELETE",
                    headers: authHeaders(),
                }
            );

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(
                    err.detail || "Failed to delete task."
                );
            }

            onClose();
            onTaskUpdated?.();

        } catch (err) {
            setDeleteTaskError(
                err.message || "Failed to delete task."
            );
        } finally {
            setDeletingTask(false);
        }
    };

    const canManageAssignments =
        selectedTask?.can_manage_assignments === true;

    const assignableIds =
        selectedTask?.assignable_user_ids || [];

    const existingAssignees =
        selectedTask?.assignees || [];

    const protectedAssigneeIds =
        projectRole === "contractor"
            ? existingAssignees
                .map((user) => Number(user.user_id))
                .filter((id) => !assignableIds.includes(id))
            : [];

    const assignmentOptions = [
        ...assignees.filter(
            (user) =>
                projectRole !== "contractor" ||
                assignableIds.includes(Number(user.user_id)) ||
                protectedAssigneeIds.includes(Number(user.user_id))
        ),
        ...existingAssignees.filter(
            (user) =>
                !assignees.some(
                    (option) =>
                        Number(option.user_id) === Number(user.user_id)
                )
        ),
    ];

    const saveAssignment = async () => {
        if (!selectedTask || savingAssignment || !canManageAssignments) return;

        setAssignmentError("");
        setSavingAssignment(true);

        const formData = new FormData();

        formData.append(
            "assignee_ids",
            JSON.stringify(selectedAssigneeIds)
        );

        try {
            const res = await fetch(
                `${BASE_URL}/tasks/${selectedTask.id}`,
                {
                    method: "PATCH",
                    headers: authHeaders(),
                    body: formData,
                }
            );

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));

                throw new Error(
                    typeof err.detail === "string"
                        ? err.detail
                        : "Failed to save assignments."
                );
            }

            const updated = await res.json();

            setSelectedTask((prev) => ({
                ...prev,
                assigned_to: updated.assigned_to,
                assignees: updated.assignees || [],
                can_manage_assignments:
                    projectRole === "contractor"
                        ? (
                            Number(prev.created_by_user_id) === getUserId() ||
                            (updated.assignees || []).some(
                                (user) =>
                                    Number(user.user_id) === getUserId()
                            )
                        )
                        : prev.can_manage_assignments,
            }));

            setSelectedAssigneeIds(
                (updated.assignees || []).map(
                    (user) => Number(user.user_id)
                )
            );

            onTaskUpdated?.(updated);

            alert("Assignments saved.");

        } catch (err) {
            setAssignmentError(
                err.message || "Failed to save assignments."
            );
        } finally {
            setSavingAssignment(false);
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


    const canDeleteComment = (comment) => {
        const userId = getUserId();

        return (
            projectRole === "admin" ||
            projectRole === "manager" ||
            (userId !== null && Number(comment.user_id) === userId)
        );
    };

    const deleteComment = async (comment) => {
        if (!canDeleteComment(comment) || deletingCommentId !== null) {
            return;
        }

        if (!window.confirm("Are you sure you want to delete this comment?")) {
            return;
        }

        setDeletingCommentId(comment.id);

        try {
            const res = await fetch(
                `${BASE_URL}/comments/${comment.id}`,
                {
                    method: "DELETE",
                    headers: authHeaders(),
                }
            );

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.detail || "Failed to delete comment.");
            }

            setComments((previous) =>
                previous.filter((c) => c.id !== comment.id)
            );
        } catch (err) {
            alert(err.message);
        } finally {
            setDeletingCommentId(null);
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

    const isAssignedToCurrentUser =
        getUserId() !== null &&
        (selectedTask?.assignees || []).some(
            (user) => Number(user.user_id) === getUserId()
        );

    const canSubmitForReview =
        can(projectRole, "readyForReview") &&
        selectedTask?.status === "Open" &&
        (
            projectRole === "admin" ||
            projectRole === "manager" ||
            (
                ["contractor", "subcontractor"].includes(projectRole) &&
                isAssignedToCurrentUser
            )
        );

    const canReviewTask =
        can(projectRole, "closeTask") &&
        selectedTask?.status === "Ready for Review";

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
                        <p>
                            <strong>Assigned to:</strong>{" "}
                            {selectedTask.assignees?.length > 0
                                ? selectedTask.assignees
                                    .map((user) => user.name)
                                    .join(", ")
                                : selectedTask.assigned_to || "Unassigned"}
                        </p>
                        {selectedTask.status === "Closed" && selectedTask.closed_by && (
                            <p>
                                <strong>Closed by:</strong> {selectedTask.closed_by}
                                {selectedTask.closed_at
                                    ? ` (${new Date(selectedTask.closed_at).toLocaleString()})`
                                    : ""}
                            </p>
                        )}

                        {canManageAssignments && (
                            <div
                                style={{
                                    margin: "12px 0",
                                    borderTop: "1px solid #e2e8f0",
                                    paddingTop: "12px",
                                }}
                            >
                                <AssigneeSelector
                                    assignees={assignmentOptions}
                                    selectedIds={selectedAssigneeIds}
                                    protectedIds={protectedAssigneeIds}
                                    onChange={(ids) => {
                                        setSelectedAssigneeIds(ids);
                                        setAssignmentError("");
                                    }}
                                    disabled={savingAssignment}
                                    label="Manage Assignments"
                                />

                                {assignmentError && (
                                    <p
                                        role="alert"
                                        style={{
                                            color: "#dc2626",
                                            fontSize: "14px",
                                            marginBottom: "10px",
                                        }}
                                    >
                                        {assignmentError}
                                    </p>
                                )}

                                <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={saveAssignment}
                                    disabled={savingAssignment}
                                    style={{ width: "100%" }}
                                >
                                    {savingAssignment
                                        ? "Saving..."
                                        : "Save Assignments"}
                                </button>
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
                                        {canDeleteComment(c) && (
                                            <button
                                                type="button"
                                                onClick={() => deleteComment(c)}
                                                disabled={deletingCommentId !== null}
                                                style={{
                                                    background: "transparent",
                                                    border: "none",
                                                    color: "#dc2626",
                                                    cursor: "pointer",
                                                    fontSize: 12,
                                                    padding: 0,
                                                    marginTop: 4,
                                                }}
                                            >
                                                {deletingCommentId === c.id ? "Deleting..." : "Delete"}
                                            </button>
                                        )}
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
                            {markerId != null &&
                                onDeleteMarker &&
                                canDeleteCurrentMarker && (
                                    <button
                                        className="btn-secondary"
                                        onClick={() =>
                                            onDeleteMarker(
                                                markerId,
                                                selectedTask.id,
                                                selectedTask.created_by_user_id
                                            )
                                        }
                                    >
                                        Delete Marker
                                    </button>
                                )}
                            {/* Standalone Task Deletion */}
                            {selectedTask.has_marker === false &&
                                canDeleteOwnedRecord(
                                    projectRole,
                                    selectedTask.created_by_user_id
                                ) && (
                                    <button
                                        type="button"
                                        className="btn-secondary"
                                        disabled={deletingTask}
                                        style={{ color: "#dc2626" }}
                                        onClick={handleDeleteTask}
                                    >
                                        {deletingTask ? "Deleting..." : "Delete Task"}
                                    </button>
                                )}

                            {deleteTaskError && (
                                <p role="alert" style={{ color: "#dc2626" }}>
                                    {deleteTaskError}
                                </p>
                            )}

                            {canSubmitForReview && (
                                <button
                                    type="button"
                                    className="btn-secondary"
                                    onClick={() => setTaskStatus("Ready for Review")}
                                >
                                    Ready for Review
                                </button>
                            )}

                            {canReviewTask && (
                                <>
                                    <button
                                        type="button"
                                        className="btn-secondary"
                                        onClick={() => setTaskStatus("Open")}
                                    >
                                        Return to Open
                                    </button>

                                    <button
                                        type="button"
                                        className="btn-primary"
                                        onClick={() => setTaskStatus("Closed")}
                                    >
                                        Mark Complete
                                    </button>
                                </>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}