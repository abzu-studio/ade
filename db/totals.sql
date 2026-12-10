-- The same figures as `scripts/mysql-import.ts totals`, asked of the database.
-- Uso: mysql -N -B <base> < db/totals.sql | sort
SELECT s.id, m.metric, m.value FROM spaces s JOIN (
  SELECT space_id, 'people' metric, COUNT(*) value FROM people GROUP BY space_id
  UNION ALL SELECT space_id, 'people.active', SUM(active) FROM people GROUP BY space_id
  UNION ALL SELECT space_id, 'people.chars', SUM(CHAR_LENGTH(name) + CHAR_LENGTH(email) + CHAR_LENGTH(notes)) FROM people GROUP BY space_id
  UNION ALL SELECT space_id, 'groups', COUNT(*) FROM person_groups GROUP BY space_id
  UNION ALL SELECT space_id, 'memberships', COUNT(*) FROM memberships GROUP BY space_id
  UNION ALL SELECT space_id, 'memberships.open', SUM(end_date IS NULL) FROM memberships GROUP BY space_id
  UNION ALL SELECT space_id, 'periods', COUNT(*) FROM periods GROUP BY space_id
  UNION ALL SELECT space_id, 'components', COUNT(*) FROM components GROUP BY space_id
  UNION ALL SELECT space_id, 'categories', COUNT(*) FROM categories GROUP BY space_id
  UNION ALL SELECT space_id, 'events', COUNT(*) FROM events GROUP BY space_id
  UNION ALL SELECT space_id, 'events.capacity', SUM(capacity) FROM events GROUP BY space_id
  UNION ALL SELECT space_id, 'events.chars', SUM(CHAR_LENGTH(name) + CHAR_LENGTH(notes)) FROM events GROUP BY space_id
  UNION ALL SELECT space_id, 'participants', COUNT(*) FROM event_participants GROUP BY space_id
  UNION ALL SELECT space_id, CONCAT('attendance.', status), COUNT(*) FROM attendance GROUP BY space_id, status
  UNION ALL SELECT space_id, 'volunteering', COUNT(*) FROM volunteering GROUP BY space_id
  UNION ALL SELECT space_id, CONCAT('volunteers.', status), COUNT(*) FROM volunteers GROUP BY space_id, status
  UNION ALL SELECT space_id, 'volunteers.credited', SUM(credit_category_id IS NOT NULL) FROM volunteers GROUP BY space_id
  UNION ALL SELECT space_id, 'templates', COUNT(*) FROM templates GROUP BY space_id
) m ON m.space_id = s.id;
