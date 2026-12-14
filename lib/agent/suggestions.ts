// Arranque de una conversación con el agente: los clientes y períodos que se
// eligen en pills antes de la primera pregunta, y las preguntas sugeridas para
// lo elegido (pedido del usuario, 2026-12-11).
//
// Sin imports de server (solo tipos): lo usan el layout, la página del agente y
// el componente de la conversación.
import type { AreaKey } from "../auth-shared";
import type { Client } from "../data";
import { monthShortcuts } from "../period";
import { SHOW_TASKS } from "../tasks";

// Lo justo de cada cliente para las pills y las sugerencias: el Client entero
// viajaría al navegador en cada pantalla.
export type AgentClient = { slug: string; name: string; crm: boolean; meta: boolean };
export type AgentPeriod = { month: string; label: string };

export type AgentOptions = {
  clients: AgentClient[];
  periods: AgentPeriod[];
  access: Record<AreaKey, boolean>;
};

// Se arman en el server: así el mes "actual" es el de Argentina y no el del
// reloj del navegador, y el render del server coincide con el del cliente.
export function agentOptions(clients: Client[], access: Record<AreaKey, boolean>): AgentOptions {
  return {
    clients: clients.map((c) => ({ slug: c.slug, name: c.name, crm: c.conn.crm, meta: c.conn.meta })),
    periods: monthShortcuts().reverse(),
    access,
  };
}

// Con el cliente ya elegido las preguntas no lo nombran: el contexto lo lleva.
// client null = "Todos los clientes".
export function agentSuggestions(client: AgentClient | null, access: Record<AreaKey, boolean>, clientCount: number): string[] {
  const tareas = SHOW_TASKS && access.tareas;

  const candidatas = client
    ? [
        access.crm && client.crm && "¿Cómo viene el CRM?",
        access.meta && client.meta && "¿Qué anuncio tiene el mejor CPL?",
        access.crm && client.crm && "¿De qué canal vienen más ventas?",
        access.crm && client.crm && "¿Qué vendedor cerró más ventas?",
        access.meta && client.meta && "¿Cómo rindió la inversión en Meta?",
        tareas && "¿Qué tareas quedan pendientes?",
        access.equipo && "¿Quién del equipo trabaja con este cliente?",
      ]
    : [
        access.meta && clientCount > 1 && "Compará la inversión en Meta de los clientes",
        access.crm && clientCount > 1 && "¿Qué cliente vendió más?",
        tareas && "¿Quién tiene más tareas vencidas?",
        access.equipo && "¿Cómo está repartida la carga del equipo?",
        access.clientes && "¿Qué clientes están en onboarding?",
      ];

  return candidatas.filter((s): s is string => typeof s === "string").slice(0, 3);
}
