"""One-time import from the read-only Jekyll working tree."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
legacy = root.parent / 'tomcc7-site'
site = root / 'src/content/site'

for file in sorted((legacy / '_pages').iterdir()):
    if file.stem in ('about', 'projects', 'publications', 'superreach'):
        continue  # collection-driven Astro routes
    _, metadata, body = file.read_text().split('---', 2)
    metadata = re.sub(r'^layout:.*\n', '', metadata, flags=re.M)
    body = re.sub(r"\{\{\s*['\"]([^'\"]+)['\"]\s*\|\s*relative_url\s*\}\}", r'\1', body)
    body = re.sub(r'{%.*?%}.*?(?:{% endfor %}|{% endif %})', '', body, flags=re.S) if file.stem in ('page-archive','collection-archive','sitemap','tag-archive','category-archive','year-archive','teaching','talks','portfolio') else body
    body = re.sub(r'{%.*?%}', '', body, flags=re.S)
    body = re.sub(r'^\{:.*?\}\s*$', '', body, flags=re.M)
    body = body.replace('<iframe src="/talkmap/map.html" height="700" width="850" style="border:none;">', '<iframe src="/talkmap/map.html" title="Talk locations map" loading="lazy" height="560" width="850">')
    if file.stem == '404':
        body = '\n\nThe page you were trying to view does not exist. [Back to the homepage](/) or [browse the sitemap](/sitemap/).\n'
    if file.stem == 'archive-layout-with-content':
        body += '\n\n[Browse the page archive](/page-archive/).\n'
    (site / 'pages' / (file.stem + '.md')).write_text(f'---{metadata}---\n{body.strip()}\n')

text = (legacy / '_projects/superreach.md').read_text()
body = text.split('---', 2)[2].strip()
body = re.sub(r'\{\{\s*"([^"]+)"\s*\|\s*relative_url\s*\}\}', r'\1', body)
body = re.sub(r'^<div class="table-scroll"([^\n]*) markdown="1">\n([\s\S]*?)^</div>', lambda m: m[2].strip(), body, flags=re.M)
body = re.sub(r'<img ([^>]+)>', r'<img \1 />', body).replace(' allowfullscreen>', ' allowFullScreen>')
figures = iter(range(1, 6))
body = re.sub(r'<figcaption>', lambda _: '<figcaption><strong>Figure ' + str(next(figures)) + '.</strong> ', body)
body = body.replace('<iframe class="sandbox-frame"', '<iframe class="sandbox-frame" id="live-sandbox-frame"')
body = body.replace('class="button primary"', 'class="button button-primary"').replace('GitHub Source ↗', 'GitHub Source ↗')
frontmatter = '''---
title: "SuperReach: Precise Robot Arm Control through Online SysID"
description: "A learned controller that uses recent joint motion and commands to infer how a six-axis robot arm is responding, with native MuJoCo benchmarks and a live browser sandbox."
authors:
  - name: "Che Chen"
    url: "/"
published: "2026-11-27"
seoThumbImage: "/images/superreach/sandbox-metal.png"
banner: false
showPdf: false
template: article
tocExpanded: true
tags: [robotics, robot control, online system identification]
links:
  - label: "Live Sandbox"
    url: "#live-sandbox"
  - label: "Metal Arm"
    url: "https://playercc7-superreach.static.hf.space/?robot=metal-arm"
  - label: "GitHub"
    url: "https://github.com/TomCC7/superreach"
---
'''
(root / 'src/content/superreach').mkdir(parents=True, exist_ok=True)
(root / 'src/content/superreach/article.mdx').write_text(frontmatter + '\n' + body + '\n')
# The migrated English research article is the canonical source, with no duplicate Jekyll/Liquid article.
project = site / 'projects/superreach.md'
project.write_text(text[:text.index('\n---', 3)] + '\nresearchArticle: true\n---\n')
