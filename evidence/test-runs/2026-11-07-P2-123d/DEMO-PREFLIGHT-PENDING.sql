-- READ-ONLY SQL for Coordinator; NOT executed against demo/rideguard_cloud.
SELECT school_id, school_date, COUNT(*) AS operational_sessions
FROM dismissal_session WHERE status IN ('active', 'reopened')
GROUP BY school_id, school_date HAVING COUNT(*) > 1;
