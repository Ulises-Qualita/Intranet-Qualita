---
paths:
  - "**/skills/**"
  - "**/cerebros/biblioteca/**"
  - "lib/skill*.ts"
---

# Skills

- **Vive dentro de Cerebros** (2026-11-30, pedido: "tiene más sentido llevarla dentro
  del cerebro… la skill principal, que se crea a partir del criterio del cerebro, y
  después una solapa de biblioteca"). Antes era `/skills` en la sidebar: ya no existe.
  La skill generada es la **principal** (arriba de todo en la solapa Cerebro de cada
  área) y las sueltas van en la solapa **Biblioteca**: solo en la pantalla de cada cerebro,
  con las de su área (`area`). El mapa no lleva solapas (pedido: "me gustaba como
  estaba antes"); por eso no hay General. Solapas en `cerebros/brain-tabs.tsx` (`?ver=biblioteca`), código en
  `cerebros/biblioteca/`. Pide el área `clientes` (`teamSession`), como los cerebros.

- Biblioteca de skills del equipo (2026-11-30, pedido: "una solapa llamada Skills donde
  dividido por área se puedan cargar skills y descargar"): todos cargan y descargan; actualizar y borrar, quien la cargó o un admin.
- Áreas: `SKILL_AREAS` = las de los cerebros (`BRAIN_AREAS`).
- Tabla `intranet_skills` y bucket privado `intranet-skills`
  (`docs/sql/2026-11-30-skills.sql`, RLS sin políticas, service_role). Un nombre por
  área; "Actualizar" reemplaza el archivo y sube la versión (no se guarda el anterior).
- Archivos .md, .zip o .skill hasta 20 MB, del navegador a Storage con URL firmada.
  `lib/skill-file.ts` lee el SKILL.md (también dentro del zip, con un lector propio) y
  saca nombre y descripción del encabezado. Un zip sin SKILL.md se rechaza.
- Descarga: `/api/skills/[id]` valida la sesión y redirige a una URL firmada de 1 minuto.
- UI (tercera versión, 2026-12-03, pedido: "más bonita y funcional"; la primera,
  tarjetas por área con todo a la vista, quedó "muy rara"; la segunda, áreas a la
  izquierda y filas, sobraba porque la Biblioteca ya vive dentro de un solo cerebro):
  `SkillsLibrary` recibe `area` (ya no hay menú de áreas ni `only`). Una card con
  encabezado "Biblioteca de {Área}" + Cargar skill; buscador (atajo `/`, Escape limpia,
  resalta lo encontrado con `<mark>`, busca también por autor) y orden Recientes / A–Z;
  las skills en tarjetas (`.sk-grid`, 290 px mínimo): ícono del área, tipo de archivo
  (MD/ZIP/SKILL) y versión, nombre, descripción en 3 líneas, autor con iniciales, fecha
  y peso, Borrar y Descargar. Toda la tarjeta abre la skill (`.sk-card-open`, botón
  absoluto debajo del contenido). Sin skills: zona de arrastre con tres pasos. Tocar una la abre en un modal para leerla (`skill-viewer.tsx`, pedido: "al igual que en
  cerebros"): SKILL.md renderizado (`skill-markdown.tsx`, sin HTML crudo) o el original,
  los demás archivos del zip en solapas (`readSkill` → `readSkillContents`), y ahí
  Actualizar / Borrar / Descargar. Borrar y Descargar están también en cada tarjeta. Soltar un archivo sobre la card abre la carga.
- La skill principal de cada cerebro no aparece en la lista de la Biblioteca.
