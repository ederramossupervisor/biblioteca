// Edge Function "convidar": convida supervisores por e-mail e lista a equipe.
// Só quem tem papel "admin" em public.perfis consegue usar.
//   POST { acao: "convidar", email, nome?, redirectTo? }
//   POST { acao: "listar" }
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: quem } = await admin.auth.getUser(token);
    if (!quem?.user) return json({ erro: "Sessão inválida. Entre no app novamente." }, 401);

    const { data: perfil } = await admin.from("perfis").select("papel").eq("user_id", quem.user.id).maybeSingle();
    if (perfil?.papel !== "admin") return json({ erro: "Só quem administra a equipe pode fazer isso." }, 403);

    const body = await req.json().catch(() => ({}));

    if (body.acao === "listar") {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
      if (error) return json({ erro: error.message }, 500);
      const { data: perfis } = await admin.from("perfis").select("user_id, nome, papel, escolas_definidas");
      const { data: vinculos } = await admin.from("supervisor_escolas").select("user_id");
      const porUsuario = new Map((perfis ?? []).map((p) => [p.user_id, p]));
      const escolas = new Map<string, number>();
      for (const v of vinculos ?? []) escolas.set(v.user_id, (escolas.get(v.user_id) ?? 0) + 1);
      const equipe = data.users.map((u) => ({
        id: u.id,
        email: u.email,
        nome: porUsuario.get(u.id)?.nome ?? null,
        papel: porUsuario.get(u.id)?.papel ?? "supervisor",
        escolas: escolas.get(u.id) ?? 0,
        convidado_em: u.invited_at ?? u.created_at,
        ultimo_acesso: u.last_sign_in_at ?? null,
        ativo: !!u.last_sign_in_at && !!porUsuario.get(u.id)?.escolas_definidas,
      }));
      equipe.sort((a, b) => String(a.email).localeCompare(String(b.email)));
      return json({ equipe });
    }

    if (body.acao === "convidar") {
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!EMAIL.test(email)) return json({ erro: "Informe um e-mail válido." }, 400);
      const opcoes: { redirectTo?: string; data?: Record<string, string> } = {};
      if (typeof body.redirectTo === "string" && body.redirectTo.startsWith("http")) opcoes.redirectTo = body.redirectTo;
      const nome = String(body.nome ?? "").trim();
      if (nome) opcoes.data = { nome };
      const { error } = await admin.auth.admin.inviteUserByEmail(email, opcoes);
      if (error) {
        const jaExiste = /already|registered|exists/i.test(error.message);
        return json({ erro: jaExiste ? "Este e-mail já tem cadastro." : error.message }, 400);
      }
      return json({ ok: true });
    }

    return json({ erro: "ação desconhecida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ erro: String((e as Error)?.message ?? e) }, 500);
  }
});
