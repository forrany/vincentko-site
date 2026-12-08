/**
 * Collection accessors for pages. Thin wrappers over `getCollection()` and the
 * pure helpers in `./content`, so every page agrees on what "published" means
 * and in which order things appear. Build-time only (imports `astro:content`).
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import {
  findWork,
  getAdjacentPosts,
  getCategoryIndex,
  getPostSerials,
  getRecentPosts,
  getRelatedPostsForWork,
  getTagIndex,
  groupPostsByYear,
  sortWorks,
} from './content';

export type PostEntry = CollectionEntry<'posts'>;
export type WorkEntry = CollectionEntry<'works'>;

/** Published posts (no drafts), newest first. */
export async function getPublishedPosts(): Promise<PostEntry[]> {
  return getRecentPosts(await getCollection('posts'));
}

/** Every work: featured ones first in `featuredOrder`, so Weaver leads. */
export async function getWorks(): Promise<WorkEntry[]> {
  return sortWorks(await getCollection('works'));
}

export async function getWork(slug: string | undefined): Promise<WorkEntry | undefined> {
  return findWork(await getCollection('works'), slug);
}

/** Published posts whose `relatedWork` is this work's slug, newest first. */
export async function getPostsForWork(workSlug: string): Promise<PostEntry[]> {
  return getRelatedPostsForWork(await getCollection('posts'), workSlug);
}

/** Published posts grouped by year (Asia/Shanghai), newest year first. */
export async function getPostsByYear() {
  return groupPostsByYear(await getCollection('posts'));
}

export async function getPostNeighbours(slug: string) {
  return getAdjacentPosts(await getCollection('posts'), slug);
}

/** Serial number per post slug, 1 for the oldest published post. */
export async function getSerials() {
  return getPostSerials(await getCollection('posts'));
}

export async function getTags() {
  return getTagIndex(await getCollection('posts'));
}

export async function getCategories() {
  return getCategoryIndex(await getCollection('posts'));
}
