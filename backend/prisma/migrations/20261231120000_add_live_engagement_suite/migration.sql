-- Live Event Engagement Suite (QR Meme Traps, Treasure Hunt, Live Polls, Wall, Wedding Wrapped & Finale Awards)

CREATE TABLE IF NOT EXISTS "event_engagement_configs" (
    "id" SERIAL NOT NULL,
    "event_id" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "flavor" VARCHAR(40) NOT NULL DEFAULT 'genz_tollywood',
    "tagline" VARCHAR(200),
    "bride_side_label" VARCHAR(60) NOT NULL DEFAULT 'Bride Squad',
    "groom_side_label" VARCHAR(60) NOT NULL DEFAULT 'Groom Squad',
    "wifi_name" VARCHAR(120),
    "wifi_password" VARCHAR(120),
    "screen_mode" VARCHAR(20) NOT NULL DEFAULT 'auto',
    "active_slide" VARCHAR(30) NOT NULL DEFAULT 'analytics',
    "cycle_seconds" INTEGER NOT NULL DEFAULT 18,
    "finale_stage" VARCHAR(20) NOT NULL DEFAULT 'idle',
    "finale_snapshot_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_engagement_configs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_engagement_configs_event_id_key" UNIQUE ("event_id"),
    CONSTRAINT "event_engagement_configs_event_id_fkey"
      FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "event_engagement_players" (
    "id" SERIAL NOT NULL,
    "event_id" INTEGER NOT NULL,
    "token" VARCHAR(80) NOT NULL,
    "guest_id" INTEGER,
    "display_name" VARCHAR(80) NOT NULL,
    "squad" VARCHAR(60) NOT NULL DEFAULT 'Friends',
    "vibe_pick" VARCHAR(100),
    "status_pick" VARCHAR(100),
    "points" INTEGER NOT NULL DEFAULT 50,
    "coins" INTEGER NOT NULL DEFAULT 1000,
    "hunt_step" INTEGER NOT NULL DEFAULT 0,
    "hunt_started_at" TIMESTAMP(3),
    "hunt_completed_at" TIMESTAMP(3),
    "hunt_elapsed_ms" INTEGER,
    "side_quest_key" VARCHAR(60),
    "side_quest_done" BOOLEAN NOT NULL DEFAULT false,
    "bingo_state" JSONB NOT NULL DEFAULT '[]',
    "bingo_completed_at" TIMESTAMP(3),
    "ai_photo_matches" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_engagement_players_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_engagement_players_token_key" UNIQUE ("token"),
    CONSTRAINT "event_engagement_players_event_id_fkey"
      FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "event_engagement_players_event_id_points_idx"
  ON "event_engagement_players"("event_id", "points" DESC);
CREATE INDEX IF NOT EXISTS "event_engagement_players_event_id_hunt_step_hunt_elapsed_ms_idx"
  ON "event_engagement_players"("event_id", "hunt_step" DESC, "hunt_elapsed_ms" ASC);
CREATE INDEX IF NOT EXISTS "event_engagement_players_event_id_coins_idx"
  ON "event_engagement_players"("event_id", "coins" DESC);

CREATE TABLE IF NOT EXISTS "event_qr_spots" (
    "id" SERIAL NOT NULL,
    "event_id" INTEGER NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'trap',
    "step_order" INTEGER,
    "title" VARCHAR(120) NOT NULL,
    "hook" VARCHAR(180) NOT NULL,
    "meme_tagline" VARCHAR(240),
    "meme_emoji" VARCHAR(16),
    "meme_image_url" VARCHAR(500),
    "clue_text" TEXT,
    "poll_question" VARCHAR(220),
    "poll_options" JSONB NOT NULL DEFAULT '[]',
    "has_rating" BOOLEAN NOT NULL DEFAULT false,
    "points_reward" INTEGER NOT NULL DEFAULT 50,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_qr_spots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_qr_spots_event_id_code_key" UNIQUE ("event_id", "code"),
    CONSTRAINT "event_qr_spots_event_id_fkey"
      FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "event_qr_spots_event_id_kind_step_order_idx"
  ON "event_qr_spots"("event_id", "kind", "step_order");

CREATE TABLE IF NOT EXISTS "event_spot_scans" (
    "id" SERIAL NOT NULL,
    "event_id" INTEGER NOT NULL,
    "spot_id" INTEGER NOT NULL,
    "player_id" INTEGER NOT NULL,
    "choice" VARCHAR(160),
    "rating" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_spot_scans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_spot_scans_spot_id_player_id_key" UNIQUE ("spot_id", "player_id"),
    CONSTRAINT "event_spot_scans_spot_id_fkey"
      FOREIGN KEY ("spot_id") REFERENCES "event_qr_spots"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "event_spot_scans_player_id_fkey"
      FOREIGN KEY ("player_id") REFERENCES "event_engagement_players"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "event_spot_scans_event_id_spot_id_idx"
  ON "event_spot_scans"("event_id", "spot_id");

CREATE TABLE IF NOT EXISTS "event_live_polls" (
    "id" SERIAL NOT NULL,
    "event_id" INTEGER NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(280),
    "option_a" VARCHAR(100) NOT NULL,
    "option_b" VARCHAR(100) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "winner" VARCHAR(5),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "event_live_polls_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_live_polls_event_id_fkey"
      FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "event_live_polls_event_id_status_created_at_idx"
  ON "event_live_polls"("event_id", "status", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "event_live_bets" (
    "id" SERIAL NOT NULL,
    "poll_id" INTEGER NOT NULL,
    "player_id" INTEGER NOT NULL,
    "pick" VARCHAR(5) NOT NULL,
    "amount" INTEGER NOT NULL,
    "payout" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_live_bets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_live_bets_poll_id_player_id_key" UNIQUE ("poll_id", "player_id"),
    CONSTRAINT "event_live_bets_poll_id_fkey"
      FOREIGN KEY ("poll_id") REFERENCES "event_live_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "event_live_bets_player_id_fkey"
      FOREIGN KEY ("player_id") REFERENCES "event_engagement_players"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "event_live_bets_poll_id_pick_idx"
  ON "event_live_bets"("poll_id", "pick");

CREATE TABLE IF NOT EXISTS "event_wall_posts" (
    "id" SERIAL NOT NULL,
    "event_id" INTEGER NOT NULL,
    "player_id" INTEGER,
    "author_name" VARCHAR(80) NOT NULL,
    "post_type" VARCHAR(30) NOT NULL DEFAULT 'hot_take',
    "priority" VARCHAR(30) NOT NULL DEFAULT 'P2-Normal',
    "target" VARCHAR(40) NOT NULL DEFAULT 'Both',
    "title" VARCHAR(140) NOT NULL,
    "body" VARCHAR(500),
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "votes_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_wall_posts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "event_wall_posts_event_id_fkey"
      FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "event_wall_posts_player_id_fkey"
      FOREIGN KEY ("player_id") REFERENCES "event_engagement_players"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "event_wall_posts_event_id_status_created_at_idx"
  ON "event_wall_posts"("event_id", "status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "event_wall_posts_event_id_status_votes_count_idx"
  ON "event_wall_posts"("event_id", "status", "votes_count" DESC);

CREATE TABLE IF NOT EXISTS "event_wall_votes" (
    "post_id" INTEGER NOT NULL,
    "player_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_wall_votes_pkey" PRIMARY KEY ("post_id", "player_id"),
    CONSTRAINT "event_wall_votes_post_id_fkey"
      FOREIGN KEY ("post_id") REFERENCES "event_wall_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "event_wall_votes_player_id_fkey"
      FOREIGN KEY ("player_id") REFERENCES "event_engagement_players"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
