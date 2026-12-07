
-- Sprint 3 Database Migration
-- Back up the existing database before running.
-- Run against the application's existing PostgreSQL database
-- while the backend is stopped.

BEGIN;

-- 1. Track task ownership using the creator's user ID.
ALTER TABLE tasks
ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER
REFERENCES users(user_id);

-- 2. Support multiple users assigned to the same task.
CREATE TABLE IF NOT EXISTS task_assignments (
    id SERIAL PRIMARY KEY,
    task_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,

    CONSTRAINT fk_assignment_task
        FOREIGN KEY (task_id)
        REFERENCES tasks(id)
        ON DELETE CASCADE,

    CONSTRAINT fk_assignment_user
        FOREIGN KEY (user_id)
        REFERENCES users(user_id),

    CONSTRAINT uq_task_user
        UNIQUE (task_id, user_id)
);

-- 3. Improve assignment lookup performance.
CREATE INDEX IF NOT EXISTS ix_task_assignments_user_id
ON task_assignments(user_id);

-- 4. Migrate existing single-user assignments.
-- Only migrate assignments with one unique eligible match.
INSERT INTO task_assignments (task_id, user_id)
SELECT
    t.id,
    MIN(u.user_id)
FROM tasks t
JOIN project_members pm
    ON pm.project_id = t.project_id
    AND pm.role IN (
        'contractor',
        'subcontractor',
        'manager'
    )
JOIN users u
    ON u.user_id = pm.user_id
    AND u.name = TRIM(t.assigned_to)
WHERE t.assigned_to IS NOT NULL
    AND TRIM(t.assigned_to) <> ''
    AND NOT EXISTS (
        SELECT 1
        FROM task_assignments ta
        WHERE ta.task_id = t.id
    )
GROUP BY t.id
HAVING COUNT(u.user_id) = 1
ON CONFLICT (task_id, user_id) DO NOTHING;


ALTER TABLE markers
ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER
REFERENCES users(user_id);

-- 5. Track marker ownership using the creator's user ID.
ALTER TABLE markers
ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER
REFERENCES users(user_id);

COMMIT;
