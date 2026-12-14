const Auth = (() => {
  const sb = () => Db.client;

  const sessao = async () => (await sb().auth.getSession()).data.session;

  const entrar = async (email, senha) => {
    const { error } = await sb().auth.signInWithPassword({ email, password: senha });
    if (error) throw error;
  };

  const sair = () => sb().auth.signOut();

  const aoMudar = cb => sb().auth.onAuthStateChange((_evento, s) => cb(s));

  return { sessao, entrar, sair, aoMudar };
})();
