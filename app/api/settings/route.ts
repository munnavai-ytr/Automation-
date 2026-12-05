import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let { data: config } = await supabase
    .from("agent_configs")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!config) {
    const { data: created } = await supabase
      .from("agent_configs")
      .insert({ user_id: user.id })
      .select("*")
      .single();
    config = created;
  }

  return NextResponse.json({ config });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const allowed = ["max_concurrent_agents", "failover_enabled", "preferred_provider_order"];
  const update: Record<string, unknown> = {};
  for (const field of allowed) {
    if (field in body) update[field] = body[field];
  }

  const { data, error } = await supabase
    .from("agent_configs")
    .upsert({ user_id: user.id, ...update }, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ config: data });
}
