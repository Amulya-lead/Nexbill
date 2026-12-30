terraform {
  required_version = ">= 1.6.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "project_id" {
  type = string
}

variable "region" {
  type    = string
  default = "asia-south1"
}

provider "google" {
  project = var.project_id
  region  = var.region
}

# 1. Cloud SQL PostgreSQL 16 (Regional Multi-Zone HA + PITR Automated Backups)
resource "google_sql_database_instance" "nexbill_primary" {
  name                = "nexbill-pg-primary"
  database_version    = "POSTGRES_16"
  region              = var.region
  deletion_protection = true

  settings {
    tier              = "db-custom-2-8192"
    availability_type = "REGIONAL"
    disk_type         = "PD_SSD"
    disk_size         = 50
    disk_autoresize   = true

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      start_time                     = "02:00"
      transaction_log_retention_days = 7
      backup_retention_settings {
        retained_backups = 30
      }
    }

    database_flags {
      name  = "max_connections"
      value = "500"
    }
    database_flags {
      name  = "statement_timeout"
      value = "15000"
    }
    database_flags {
      name  = "lock_timeout"
      value = "5000"
    }
  }
}

resource "google_sql_database_instance" "nexbill_read_replica" {
  name                 = "nexbill-pg-analytics-replica"
  master_instance_name = google_sql_database_instance.nexbill_primary.name
  region               = var.region
  database_version     = "POSTGRES_16"

  settings {
    tier            = "db-custom-2-4096"
    disk_type       = "PD_SSD"
    disk_autoresize = true
  }
}

# 2. Async Pub/Sub Event Queue + Dead-Letter Topic for Zero-Drop Background Processing
resource "google_pubsub_topic" "nexbill_events_dlq" {
  name = "nexbill-events-dlq"
}

resource "google_pubsub_topic" "nexbill_events" {
  name = "nexbill-domain-events"
}

resource "google_pubsub_subscription" "nexbill_worker_sub" {
  name  = "nexbill-async-workers"
  topic = google_pubsub_topic.nexbill_events.id

  ack_deadline_seconds       = 30
  message_retention_duration = "604800s"

  retry_policy {
    minimum_backoff = "5s"
    maximum_backoff = "300s"
  }

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.nexbill_events_dlq.id
    max_delivery_attempts = 10
  }
}

# 3. Versioned Object Storage for Daily Backups & Tax Invoices
resource "google_storage_bucket" "nexbill_backups" {
  name                        = "${var.project_id}-nexbill-backups"
  location                    = var.region
  uniform_bucket_level_access = true

  versioning {
    enabled = true
  }

  lifecycle_rule {
    condition {
      age = 3650
    }
    action {
      type = "SetStorageClass"
      storage_class = "ARCHIVE"
    }
  }
}

# 4. Auto-scaling Cloud Run API Service (handles massive spikes smoothly)
resource "google_cloud_run_v2_service" "nexbill_api" {
  name     = "nexbill-retail-os-api"
  location = var.region

  template {
    max_instance_request_concurrency = 250
    scaling {
      min_instance_count = 1
      max_instance_count = 50
    }
    containers {
      image = "${var.region}-docker.pkg.dev/${var.project_id}/nexbill/nexbill-api:latest"
      resources {
        limits = {
          cpu    = "2"
          memory = "1Gi"
        }
        startup_cpu_boost = true
      }
      startup_probe {
        http_get {
          path = "/api/health"
        }
      }
      liveness_probe {
        http_get {
          path = "/api/health"
        }
      }
    }
  }
}
