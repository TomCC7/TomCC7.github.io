const projectsRaw = import.meta.glob('./projects/*.md', { eager: true });
const pubsRaw = import.meta.glob('./publications/*.md', { eager: true });
const pagesRaw = import.meta.glob('./pages/*.md', { eager: true });

const entries = (modules: Record<string, any>) => Object.entries(modules).map(([file, mod]) => {
  const id = file.split('/').at(-1)!.replace(/\.md$/, '');
  return { ...mod.frontmatter, id, slug: id.replace(/^\d{4}-\d{2}-\d{2}-/, ''), url: mod.frontmatter.permalink, Content: mod.Content };
});

export const projects = entries(projectsRaw)
  .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || b.id.localeCompare(a.id))
  .map(p => ({ ...p, url: `/projects/${p.slug}/`, year: p.id.match(/^\d{4}/)?.[0] }));
export const publications = entries(pubsRaw).sort((a, b) => String(b.date).localeCompare(String(a.date)))
  .map(p => ({ ...p, year: String(p.date).slice(0, 4), url: `${p.permalink}/` }));
export const pages = entries(pagesRaw).sort((a, b) => a.title.localeCompare(b.title));
export const directory = [
  { title: 'Home', url: '/' }, { title: 'Projects', url: '/projects/' }, { title: 'Publications', url: '/publications/' },
  ...pages.filter(p => p.id !== '404'),
];
