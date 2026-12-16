from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import StoryCreateRequest, StoryId, StoryUpdateRequest, StoryVoteRequest

router = APIRouter()


@router.get("/api/story")
async def list_stories(request: Request):
    runtime = get_runtime(request)
    return ok_response({"stories": await runtime.list_stories()})


@router.post("/api/story", status_code=201)
async def create_story(request: Request, body: StoryCreateRequest):
    runtime = get_runtime(request)
    story = await runtime.create_story(body)
    return ok_response({"story": story}, 201)


@router.put("/api/story/{story_id}")
async def update_story(request: Request, story_id: StoryId, body: StoryUpdateRequest):
    runtime = get_runtime(request)
    story = await runtime.update_story(story_id, body)
    return ok_response({"story": story})


@router.delete("/api/story/{story_id}")
async def delete_story(request: Request, story_id: StoryId):
    runtime = get_runtime(request)
    await runtime.delete_story(story_id)
    return ok_response({"deleted_id": story_id})


@router.post("/api/story/vote")
async def vote_story(request: Request, body: StoryVoteRequest):
    runtime = get_runtime(request)
    return ok_response(await runtime.vote_story(body))
