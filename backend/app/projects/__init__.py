"""GitHub and local project catalog sync package."""

from app.projects.github_sync import ProjectSyncResult, sync_github_projects

__all__ = ["ProjectSyncResult", "sync_github_projects"]
