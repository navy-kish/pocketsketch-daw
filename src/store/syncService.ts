import type { SongProject } from '../types/music';

export interface DriveSyncStatus {
  online: boolean;
  syncing: boolean;
  lastDriveSyncAt: string | null;
  lastDriveError: string | null;
  driveTarget?: string;
}

export async function fetchServerProjects(): Promise<{
  projects: SongProject[];
  drive: DriveSyncStatus;
} | null> {
  try {
    const res = await fetch('/api/projects', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      projects: Array.isArray(data.projects) ? (data.projects as SongProject[]) : [],
      drive: {
        online: true,
        syncing: Boolean(data.drive?.syncing),
        lastDriveSyncAt: data.drive?.lastDriveSyncAt ?? null,
        lastDriveError: data.drive?.lastDriveError ?? null,
        driveTarget: data.drive?.driveTarget,
      },
    };
  } catch {
    return null;
  }
}

export async function pushProjectToServer(
  project: SongProject
): Promise<DriveSyncStatus | null> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(project),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      online: true,
      syncing: Boolean(data.drive?.syncing),
      lastDriveSyncAt: data.drive?.lastDriveSyncAt ?? null,
      lastDriveError: data.drive?.lastDriveError ?? null,
      driveTarget: data.drive?.driveTarget,
    };
  } catch {
    return null;
  }
}

export async function deleteProjectOnServer(id: string): Promise<DriveSyncStatus | null> {
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      online: true,
      syncing: Boolean(data.drive?.syncing),
      lastDriveSyncAt: data.drive?.lastDriveSyncAt ?? null,
      lastDriveError: data.drive?.lastDriveError ?? null,
      driveTarget: data.drive?.driveTarget,
    };
  } catch {
    return null;
  }
}

export async function triggerDriveSyncNow(): Promise<{
  ok: boolean;
  drive: DriveSyncStatus;
} | null> {
  try {
    const res = await fetch('/api/sync-now', { method: 'POST' });
    const data = await res.json();
    return {
      ok: Boolean(data.ok),
      drive: {
        online: true,
        syncing: Boolean(data.drive?.syncing),
        lastDriveSyncAt: data.drive?.lastDriveSyncAt ?? null,
        lastDriveError: data.drive?.lastDriveError ?? data.error ?? null,
        driveTarget: data.drive?.driveTarget,
      },
    };
  } catch {
    return null;
  }
}

export async function fetchDriveSyncStatus(): Promise<DriveSyncStatus | null> {
  try {
    const res = await fetch('/api/sync-status', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      online: true,
      syncing: Boolean(data.syncing),
      lastDriveSyncAt: data.lastDriveSyncAt ?? null,
      lastDriveError: data.lastDriveError ?? null,
      driveTarget: data.driveTarget,
    };
  } catch {
    return null;
  }
}
