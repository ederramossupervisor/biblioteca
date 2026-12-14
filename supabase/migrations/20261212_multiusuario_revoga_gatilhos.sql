-- As funções de gatilho só devem rodar como gatilho, nunca pela API (/rest/v1/rpc).
revoke execute on function public.novo_usuario() from public, anon, authenticated;
revoke execute on function public.novo_perfil() from public, anon, authenticated;
