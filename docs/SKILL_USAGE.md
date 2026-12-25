# Skill usage

Skills are instruction files that the coding agent (Claude Code) can load. This records which ones were really loaded
and followed for this project. "Loaded" means the skill's text was read through the Skill tool, not only seen in a list.

## Loaded and used

| Skill (exact name) | Phase | Used for | Instructions applied |
| --- | --- | --- | --- |
| `superpowers:using-superpowers` | all | Choosing skills | Check for a fitting skill before starting a kind of work |
| `superpowers:brainstorming` | 0 | Scope and approach | Compare approaches and write the design down. Its approval step was skipped, because the brief asked for no interruption |
| `frontend-design:frontend-design` | 1 | Design system | Plan before code, critique the first draft, one memorable element (the range strip), no default dashboard look. Used again for the redesign |
| `dataviz` | 1, 4 to 8 | Every chart | Colour by role, palette checked with its validator script, one axis per chart, table view for each time chart, text in text colours |
| `threejs-react-three-fiber:threejs-react-three-fiber` | 3 | Scene structure | Change objects through refs in the frame loop, one canvas, disposal, limited pixel ratio |
| `threejs-shaders:threejs-shaders` | 3 | Earth, atmosphere, lines | Colour-space and tone-mapping includes, consistent spaces in lighting |
| `threejs-materials:threejs-materials` | 3 | Spacecraft | Physically based materials, colour space of maps, shared materials |
| `threejs-performance:threejs-performance` | 9, 10 | Start-up and frame time | Measure first, decode pictures off the main thread, load 3D code only where needed |
| `vercel:deploy`, `vercel:vercel-services`, `vercel:vercel-storage` | hosting | `vercel.json` and the README section | Two services in one project, ordered rewrites, database through the marketplace. Nothing has been deployed yet |
| `superpowers:systematic-debugging` | 10 | Sporadic failed requests; a deleted scenario that reappeared | Reproduce, prove the cause, write a failing test, then change one thing |
| `superpowers:verification-before-completion` | 10 | Final check | Fresh run of every check before any statement that it passes |

## Seen but not used

| Skill | Reason |
| --- | --- |
| Other `threejs-*` skills (textures, geometry, lighting, loaders, interaction, animation, post-processing, asset pipeline) | The loaded ones covered the need; the project has no model files and no post-processing |
| `ui-ux-pro-max`, `impeccable`, `design-dna`, `emil-design-eng` and similar | One design direction is better than several mixed |
| `superpowers:test-driven-development`, `superpowers:writing-plans` | Tests were written with each part, and the plan is in `PROJECT_ODYSSEY_PLAN.md`; the skills themselves were not loaded |
| `security-review`, `code-review` | The review was done by hand; no claim is made that these ran |
| Other `vercel:*` skills | Not needed for this setup |
| GSAP, Remotion, HyperFrames and other video or marketing skills | Not related |
