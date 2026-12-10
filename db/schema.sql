-- Adê on MySQL / MariaDB.
-- One row per thing, not a snapshot of the space per change. Every data table carries space_id and
-- the key is (space_id, id), so two spaces never collide even if they share ids.
-- `version` goes up on every write: the API uses it to detect simultaneous edits row by row.
-- Works with MariaDB 10.4+ and MySQL 8. JSON fields are LONGTEXT with CHECK (json_valid).

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS ade_meta (
  k VARCHAR(64) NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS spaces (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  name VARCHAR(240) NOT NULL,
  time_zone VARCHAR(64) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS people (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  email VARCHAR(320) NOT NULL DEFAULT '',
  active TINYINT(1) NOT NULL DEFAULT 1,
  notes MEDIUMTEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  KEY people_name (space_id, name),
  CONSTRAINT people_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- "groups" is a reserved word in MySQL 8, hence the table name person_groups.
CREATE TABLE IF NOT EXISTS person_groups (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  CONSTRAINT groups_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS memberships (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  person_id VARCHAR(120) NOT NULL,
  group_id VARCHAR(120) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  KEY memberships_group (space_id, group_id),
  CONSTRAINT memberships_person FOREIGN KEY (space_id, person_id) REFERENCES people (space_id, id),
  CONSTRAINT memberships_group FOREIGN KEY (space_id, group_id) REFERENCES person_groups (space_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS periods (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  CONSTRAINT periods_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS components (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  CONSTRAINT components_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  component_id VARCHAR(120) NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  CONSTRAINT categories_component FOREIGN KEY (space_id, component_id) REFERENCES components (space_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS events (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  date DATE NOT NULL,
  time CHAR(5) NOT NULL,
  component_id VARCHAR(120) NOT NULL,
  category_id VARCHAR(120) NULL,
  status ENUM('draft', 'scheduled', 'completed', 'cancelled') NOT NULL,
  capacity INT UNSIGNED NOT NULL,
  counts_for_attendance TINYINT(1) NOT NULL DEFAULT 1,
  notes MEDIUMTEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  KEY events_date (space_id, date),
  CONSTRAINT events_component FOREIGN KEY (space_id, component_id) REFERENCES components (space_id, id),
  CONSTRAINT events_category FOREIGN KEY (space_id, category_id) REFERENCES categories (space_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Each event's list; position keeps the order in which each person was added.
CREATE TABLE IF NOT EXISTS event_participants (
  space_id VARCHAR(120) NOT NULL,
  event_id VARCHAR(120) NOT NULL,
  person_id VARCHAR(120) NOT NULL,
  position INT UNSIGNED NOT NULL,
  PRIMARY KEY (space_id, event_id, person_id),
  KEY participants_person (space_id, person_id),
  CONSTRAINT participants_event FOREIGN KEY (space_id, event_id) REFERENCES events (space_id, id) ON DELETE CASCADE,
  CONSTRAINT participants_person FOREIGN KEY (space_id, person_id) REFERENCES people (space_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  event_id VARCHAR(120) NOT NULL,
  person_id VARCHAR(120) NOT NULL,
  status ENUM('present', 'absent', 'excused', 'pending') NOT NULL,
  notes MEDIUMTEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  UNIQUE KEY attendance_once (space_id, event_id, person_id),
  KEY attendance_person (space_id, person_id),
  CONSTRAINT attendance_participant FOREIGN KEY (space_id, event_id, person_id)
    REFERENCES event_participants (space_id, event_id, person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS volunteering (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  date DATE NOT NULL,
  time CHAR(5) NOT NULL,
  category_id VARCHAR(120) NULL,
  capacity INT UNSIGNED NOT NULL,
  status ENUM('open', 'closed', 'cancelled') NOT NULL,
  notes MEDIUMTEXT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  CONSTRAINT volunteering_category FOREIGN KEY (space_id, category_id) REFERENCES categories (space_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS volunteers (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  volunteering_id VARCHAR(120) NOT NULL,
  person_id VARCHAR(120) NOT NULL,
  status ENUM('interested', 'selected', 'completed', 'declined', 'absent') NOT NULL,
  notes MEDIUMTEXT NOT NULL,
  credit_category_id VARCHAR(120) NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  UNIQUE KEY volunteers_once (space_id, volunteering_id, person_id),
  KEY volunteers_person (space_id, person_id),
  CONSTRAINT volunteers_volunteering FOREIGN KEY (space_id, volunteering_id) REFERENCES volunteering (space_id, id) ON DELETE CASCADE,
  CONSTRAINT volunteers_person FOREIGN KEY (space_id, person_id) REFERENCES people (space_id, id),
  CONSTRAINT volunteers_credit FOREIGN KEY (space_id, credit_category_id) REFERENCES categories (space_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Document templates. Blocks and the background PDF are stored as they are (JSON and base64).
CREATE TABLE IF NOT EXISTS templates (
  space_id VARCHAR(120) NOT NULL,
  id VARCHAR(120) NOT NULL,
  name VARCHAR(240) NOT NULL,
  margin_top DOUBLE NULL,
  margin_bottom DOUBLE NULL,
  background_pdf LONGTEXT NULL,
  blocks LONGTEXT NOT NULL CHECK (json_valid(blocks)),
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (space_id, id),
  CONSTRAINT templates_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sign-in accounts (kept in users.json today). The hash is PHP's password_hash.
CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  name VARCHAR(240) NOT NULL,
  email VARCHAR(320) NOT NULL,
  role ENUM('admin', 'editor', 'viewer') NOT NULL,
  hash VARCHAR(255) NOT NULL,
  stamp VARCHAR(64) NOT NULL,
  created VARCHAR(40) NULL,
  UNIQUE KEY users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Change log: replaces full snapshots. It starts empty on the day of the move to MySQL; earlier
-- history stays archived in the original workspace.json.
CREATE TABLE IF NOT EXISTS changes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  space_id VARCHAR(120) NOT NULL,
  at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  user_id VARCHAR(120) NULL,
  author VARCHAR(200) NOT NULL,
  label VARCHAR(300) NOT NULL,
  entity VARCHAR(40) NOT NULL,
  entity_id VARCHAR(120) NOT NULL,
  before_json LONGTEXT NULL CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json LONGTEXT NULL CHECK (after_json IS NULL OR json_valid(after_json)),
  KEY changes_space_at (space_id, at),
  KEY changes_entity (space_id, entity, entity_id),
  CONSTRAINT changes_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
