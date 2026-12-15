// The persisted projects: per project the model with its view state, and the files that
// belong to it (other formats, computed results).
//   project: { id, holder, name, model, view, sourceUrl, dirty, updatedAt }
//   file:    { projectId, path, kind, data, revision }  `revision`: of the model it was computed from
// `holder` is the page that opened the project last. Only it may save, so a page that the
// project was taken from cannot overwrite it, even if it has not noticed yet.
// Projects that no tab has open are the closed ones; of those only the newest are kept (tidy).
export const MAX_CLOSED = 10;
export const MAX_BYTES = 500 * 1024 * 1024;

export class ProjectStore {
  constructor(database) {
    this.database = database;
  }

  files(projectId) {
    return this.database.run('readonly', async tx => filesOf(await tx.getAll('files'), projectId));
  }

  // A new project with its files. All or nothing.
  add(project, files = []) {
    return this.database.run('readwrite', async tx => {
      await tx.put('projects', project);
      for (const file of files) await tx.put('files', { ...file, projectId: project.id });
    });
  }

  // The project, now held by `holder`; or null
  claim(id, holder) {
    return this.database.run('readwrite', async tx => {
      const project = await tx.get('projects', id);
      if (!project) return null;
      const claimed = { ...project, holder };
      await tx.put('projects', claimed);
      return claimed;
    });
  }

  // False when the project is gone or held by another page now
  save(project) {
    return this.database.run('readwrite', async tx => {
      if ((await tx.get('projects', project.id))?.holder !== project.holder) return false;
      await tx.put('projects', project);
      return true;
    });
  }

  remove(id) {
    return this.database.run('readwrite', tx => remove(tx, id));
  }

  // Adds or replaces the file at `file.path`. The revision is the one of the model the
  // computation started from, so a result that arrives after an edit is stale at once.
  putFile(projectId, { path, kind, data, revision }) {
    if (!revision) throw new Error(`File without model revision: ${path}`);
    return this.database.run('readwrite', async tx => {
      if (!(await tx.get('projects', projectId))) return false;
      await tx.put('files', { projectId, path, kind, data, revision });
      return true;
    });
  }

  // All projects, the last changed first: { id, name, updatedAt, size, open }.
  // `openIds`: the ids of the projects some tab has open.
  list(openIds) {
    return this.database.run('readonly', async tx => (await summaries(tx))
      .map(({ fingerprint, ...summary }) => ({ ...summary, open: openIds.has(summary.id) })));
  }

  // Of the closed projects, keeps one per content and only as many as the limits allow;
  // the newest is kept whatever its size
  tidy(openIds) {
    return this.database.run('readwrite', async tx => {
      const seen = new Set();
      let count = 0, bytes = 0;
      for (const { id, size, fingerprint } of await summaries(tx)) {
        if (openIds.has(id)) continue;
        const duplicate = seen.has(fingerprint);
        seen.add(fingerprint);
        if (!duplicate) {
          count++;
          bytes += size;
        }
        if (duplicate || (count > 1 && (count > MAX_CLOSED || bytes > MAX_BYTES))) await remove(tx, id);
      }
    });
  }
}

const filesOf = (files, projectId) => files.filter(file => file.projectId === projectId);

async function remove(tx, id) {
  for (const { path } of filesOf(await tx.getAll('files'), id)) await tx.delete('files', [id, path]);
  await tx.delete('projects', id);
}

// The projects, the last changed first, with their size and what makes two of them equal
async function summaries(tx) {
  const files = await tx.getAll('files');
  return (await tx.getAll('projects'))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ id, name, model, updatedAt }) => {
      const own = filesOf(files, id).map(file => [file.path, file.revision, file.data.size ?? file.data.length]).sort();
      const content = JSON.stringify([name, model, own]);
      return { id, name, updatedAt, size: content.length + own.reduce((sum, file) => sum + file[2], 0), fingerprint: content };
    });
}
