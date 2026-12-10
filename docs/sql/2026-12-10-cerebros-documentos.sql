-- Cerebros: documentos y notas que Claude interpreta igual que las reuniones
-- (Cargar información → Archivos / Nota). Ver .claude/rules/cerebros.md.
--
-- Suma 'documento' (un archivo que no es una reunión: brief, manual, guía…) y
-- 'nota' (texto escrito por el equipo) a las fuentes posibles de
-- intranet_brain_meetings. Se guardan, revisan y borran como las reuniones.
--
-- Correr en Supabase → SQL Editor (proyecto compartido: solo toca objetos
-- con el prefijo intranet_).

alter table public.intranet_brain_meetings
  drop constraint if exists intranet_brain_meetings_source_check;
alter table public.intranet_brain_meetings
  add constraint intranet_brain_meetings_source_check
  check (source in ('calendario', 'archivo', 'texto', 'notion', 'documento', 'nota'));
