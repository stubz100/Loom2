"""The orchestrator's routes, one module per domain (D37). `api.create_app` includes `ROUTERS` in this order."""
from . import assets, audio, blobs, board, cast, clay, clips, documents, engine, events_ws, finals, frames, graphs, groups, ideas, jobs, looks, meta, models, motion, panorama, preset_icons, projects, retouch, settings, sides, stages, story, timelines

ROUTERS = [meta.router, settings.router, projects.router, board.router, cast.router, looks.router, clay.router, assets.router, groups.router, documents.router, clips.router, timelines.router,
           stages.router, finals.router, frames.router, graphs.router, ideas.router, story.router, panorama.router, sides.router, motion.router, jobs.router, models.router, engine.router, blobs.router, retouch.router, preset_icons.router, audio.router, events_ws.router]
