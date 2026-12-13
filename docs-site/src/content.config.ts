import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { pages } from '../scripts/catalog.mjs';

export const collections = {
  docs: defineCollection({
    loader: glob({ base: './.generated/docs', pattern: pages.map(page => page.file) }),
    schema: docsSchema(),
  }),
};
