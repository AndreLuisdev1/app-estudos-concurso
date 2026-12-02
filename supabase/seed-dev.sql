-- =====================================================================
-- seed-dev.sql — SOMENTE desenvolvimento local (supabase db reset / SEED=dev).
-- NUNCA aplicar em produção: o projeto de produção nasce VAZIO (sem prova, sem
-- edital, sem materiais) e o curador cadastra tudo pelo onboarding (DESENHO §11.4).
-- Sem dados pessoais.
-- Prova de EXEMPLO montada a partir de fontes públicas sobre o edital
-- 73/2026 DGRH/Unicamp (Enfermeiro). A CONFIRMAR: a prova exata da Julia,
-- a banca e o conteúdo programático oficial (ver DESENHO §2.3).
-- =====================================================================
insert into public.provas (id, nome, orgao, banca, cargo, edital_ref, data_prova, formato, num_alternativas,
                           questoes_na_prova, estilo_banca, estoque_minimo_por_assunto, tamanho_lote, max_tentativas_por_lote)
values ('00000000-0000-4000-8000-000000000001',
        'EXEMPLO — Enfermeiro Unicamp (a confirmar)', 'Unicamp', 'DGRH/Unicamp (a confirmar)', 'Enfermeiro',
        'Edital 73/2026 (a confirmar)', null, 'multipla_escolha', 5, 40,
        'Questões objetivas de conhecimentos específicos de enfermagem, 5 alternativas (A–E), uma correta. Enunciados curtos a médios, frequentemente com caso clínico.',
        10, 20, 40);

insert into public.assuntos (prova_id, codigo, nome, ordem) values
  ('00000000-0000-4000-8000-000000000001', '1',  'Fundamentos, procedimentos e cuidados (adulto, pediátrico e neonatal)', 1),
  ('00000000-0000-4000-8000-000000000001', '2',  'Processo de Enfermagem e registros da assistência', 2),
  ('00000000-0000-4000-8000-000000000001', '3',  'Administração segura de medicamentos, cálculos e terapia infusional', 3),
  ('00000000-0000-4000-8000-000000000001', '4',  'Segurança do paciente, higienização das mãos e IRAS', 4),
  ('00000000-0000-4000-8000-000000000001', '5',  'Ética e legislação profissional; NR-32', 5),
  ('00000000-0000-4000-8000-000000000001', '6',  'Assistência clínica e cirúrgica; paciente crítico', 6),
  ('00000000-0000-4000-8000-000000000001', '7',  'Urgências e emergências (adulto e criança)', 7),
  ('00000000-0000-4000-8000-000000000001', '8',  'Saúde da mulher: gestação de alto risco e violência sexual', 8),
  ('00000000-0000-4000-8000-000000000001', '9',  'Assistência neonatal, Método Canguru e IHAC', 9),
  ('00000000-0000-4000-8000-000000000001', '10', 'Oncologia', 10),
  ('00000000-0000-4000-8000-000000000001', '11', 'Perioperatório, Centro Cirúrgico e CME', 11),
  ('00000000-0000-4000-8000-000000000001', '12', 'Sepse, lesão por pressão, estomias e terapia nutricional enteral', 12);

-- Exemplo de subnível (árvore): 3.1 e 3.2 viram as folhas do assunto 3.
insert into public.assuntos (prova_id, pai_id, codigo, nome, ordem)
select a.prova_id, a.id, v.codigo, v.nome, v.ordem
  from public.assuntos a
  cross join (values ('3.1', 'Cálculo de dosagem e gotejamento', 1), ('3.2', 'Terapia infusional e acessos', 2)) v(codigo, nome, ordem)
 where a.prova_id = '00000000-0000-4000-8000-000000000001' and a.codigo = '3';
