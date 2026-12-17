# Análise do VAR por situação

Página com os vídeos de análise do VAR publicados pela Comissão de Arbitragem da CBF, separados em quatro situações protocolares:

- Gol / não gol
- Pênalti / não pênalti
- Cartão vermelho
- Erro de identificação

Para entrar, a pessoa faz login com Google. Só vê os vídeos quem o administrador liberou na aba **Liberar acesso**, que só aparece para o administrador.

## Como funciona

- `index.html`, `app.js`: a página (sem build), publicada pelo GitHub Pages.
- `config.js`: endereço do Supabase, chave publicável e e-mail do administrador.
- Os vídeos e a lista de acessos ficam no Supabase, nas tabelas `var_videos` e `var_acesso`. As regras de segurança (RLS) em `supabase/schema.sql` fazem o banco entregar os vídeos só para quem entrou com Google e está liberado.
- Os vídeos abrem na página da CBF, porque o Vimeo só exibe esses lances dentro do site da CBF.

## Configurar o login com Google (uma vez)

1. No [Google Cloud Console](https://console.cloud.google.com/apis/credentials), crie um **ID do cliente OAuth** do tipo **Aplicativo da Web**.
   - Em **URIs de redirecionamento autorizados**, coloque: `https://gmxskserruwbspwbaegt.supabase.co/auth/v1/callback`
2. No Supabase, abra **Authentication › Sign In / Providers › Google**, ative e cole o **ID do cliente** e a **chave secreta**.
3. No Supabase, abra **Authentication › URL Configuration** e adicione em **Redirect URLs**: `https://joelnetolic-sudo.github.io/analise-var/`

## Publicar

Em **Settings › Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
