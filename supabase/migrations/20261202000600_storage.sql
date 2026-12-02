-- =====================================================================
-- 000600 — Storage (buckets privados)
-- materiais: PDFs originais, caminho {prova_id}/{material_id}.pdf
-- ocr-temp:  imagens de páginas escaneadas renderizadas no navegador,
--            {material_id}/{pagina}.jpg — apagadas após o OCR.
-- O plano Free tem 1 GB de arquivos por organização (supabase.com/pricing).
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('materiais', 'materiais', false, 52428800, array['application/pdf']),
  ('ocr-temp',  'ocr-temp',  false,  5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy membros_leem_arquivos on storage.objects for select to authenticated
  using (bucket_id in ('materiais', 'ocr-temp') and (select public.eh_membro()));
create policy membros_enviam_arquivos on storage.objects for insert to authenticated
  with check (bucket_id in ('materiais', 'ocr-temp') and (select public.eh_membro()));
create policy membros_atualizam_arquivos on storage.objects for update to authenticated
  using (bucket_id in ('materiais', 'ocr-temp') and (select public.eh_membro()))
  with check (bucket_id in ('materiais', 'ocr-temp') and (select public.eh_membro()));
create policy membros_excluem_arquivos on storage.objects for delete to authenticated
  using (bucket_id in ('materiais', 'ocr-temp') and (select public.eh_membro()));
