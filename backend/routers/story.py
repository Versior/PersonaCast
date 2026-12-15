from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import dump_model, get_runtime, invoke, ok_response
from backend.schemas import StoryCreateRequest, StoryId, StoryUpdateRequest, StoryVoteRequest

router = APIRouter()


@router.get("/api/story")
async def list_stories(request: Request):
    runtime = get_runtime(request)
    return ok_response({"stories": await invoke(runtime.list_stories)})


@router.post("/api/story", status_code=201)
async def create_story(request: Request, body: StoryCreateRequest):
    runtime = get_runtime(request)
    story = await invoke(runtime.create_story, dump_model(body))
    return ok_response({"story": story}, 201)


@router.put("/api/story/{story_id}")
async def update_story(request: Request, story_id: StoryId, body: StoryUpdateRequest):
    runtime = get_runtime(request)
    story = await invoke(runtime.update_story, story_id, dump_model(body))
    return ok_response({"story": story})


@router.delete("/api/story/{story_id}")
async def delete_story(request: Request, story_id: StoryId):
    runtime = get_runtime(request)
    await invoke(runtime.delete_story, story_id)
    return ok_response({"deleted_id": story_id})


@router.post("/api/story/vote")
async def vote_story(request: Request, body: StoryVoteRequest):
    runtime = get_runtime(request)
    return ok_response(await invoke(runtime.vote_story, dump_model(body)))
