-- What a problem report says about where it happened (src/feedback/message.ts Context), as JSON; null for plain feedback.
-- The index serves the hourly limit in worker/index.ts.
ALTER TABLE feedback ADD COLUMN context TEXT;
CREATE INDEX feedback_at ON feedback (at);
