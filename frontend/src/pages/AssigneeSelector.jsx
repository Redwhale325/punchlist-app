








export default function AssigneeSelector({
    assignees = [],
    selectedIds = [],
    onChange,
    disabled = false,
    protectedIds = [],
    label = "Assign to (optional)",
}) {
    const toggleAssignee = (userId) => {
        const id = Number(userId);
        if (disabled || protectedIds.includes(id)) {
            return;
        }

        if (selectedIds.includes(id)) {
            onChange(selectedIds.filter((selectedId) => selectedId !== id));
        } else {
            onChange([...selectedIds, id]);
        }
    };

    return (
        <fieldset
            disabled={disabled}
            style={{
                border: "none",
                padding: 0,
                margin: "0 0 16px",
                minWidth: 0,
            }}
        >
            <legend
                style={{
                    fontWeight: 600,
                    marginBottom: "6px",
                }}
            >
                {label}
            </legend>

            <div
                style={{
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    padding: "8px",
                    maxHeight: "180px",
                    overflowY: "auto",
                }}
            >
                {assignees.length === 0 ? (
                    <p style={{ fontSize: "13px", margin: "4px 0" }}>
                        No eligible assignees available.
                    </p>
                ) : (
                    assignees.map((user) => (
                        <label
                            key={user.user_id}
                            style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "10px",
                                padding: "8px 4px",
                                cursor:
                                    disabled || protectedIds.includes(Number(user.user_id))
                                        ? "default"
                                        : "pointer",
                            }}
                        >
                            <input
                                type="checkbox"
                                checked={selectedIds.includes(Number(user.user_id))}
                                disabled={
                                    disabled ||
                                    protectedIds.includes(Number(user.user_id))
                                }
                                onChange={() => toggleAssignee(user.user_id)}
                                style={{
                                    width: "18px",
                                    height: "18px",
                                    margin: 0,
                                    flexShrink: 0,
                                }}
                            />

                            <span>
                                {user.name}
                                {user.role ? ` (${user.role})` : ""}

                                {protectedIds.includes(Number(user.user_id)) && (
                                    <small
                                        style={{
                                            marginLeft: "8px",
                                            color: "#64748b",
                                        }}
                                    >
                                        (Protected)
                                    </small>
                                )}
                            </span>
                        </label>
                    ))
                )}
            </div>

            <p
                style={{
                    fontSize: "13px",
                    marginTop: "6px",
                    marginBottom: 0,
                }}
            >
                {selectedIds.length === 0
                    ? "Unassigned"
                    : `${selectedIds.length} ${selectedIds.length === 1 ? "user" : "users"
                    } selected`}
            </p>
        </fieldset>
    );
}