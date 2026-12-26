"""v9.4: bolão criado no admin do site entra sozinho no desktop."""
import sqlite3
from datetime import date
import bolao_pro_v3 as m


def _db():
    c = sqlite3.connect(":memory:")
    c.executescript("""
        CREATE TABLE boloes (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, loteria TEXT,
            data_inicio TEXT, num_participantes INTEGER DEFAULT 0, valor_total REAL DEFAULT 0,
            valor_parcela REAL DEFAULT 0, descricao TEXT, status TEXT DEFAULT 'ATIVO', adm_nome TEXT DEFAULT '',
            adm_paga INTEGER DEFAULT 0, encerrado INTEGER DEFAULT 0, firebase_doc_id TEXT);
        INSERT INTO boloes (nome,loteria,status,firebase_doc_id) VALUES ('Mega Virada','Mega-Sena','ATIVO','bolao_mega_virada');
        INSERT INTO boloes (nome,loteria,status) VALUES ('Quina Junina','Quina','INATIVO');
    """)
    return c


def test_cria_novo_sem_trocar_ativo():
    c = _db()
    criados = m._boloes_site_para_local(c, [{"doc_id": "bolao_time_design", "titulo": "Time Design",
                                             "loteria": "lotofacil", "valorPorCota": 12.5}], hoje=date(2026, 12, 26))
    assert criados == ["Time Design"]
    r = c.execute("SELECT loteria,valor_parcela,status,firebase_doc_id,data_inicio FROM boloes WHERE nome='Time Design'").fetchone()
    assert r == ("Lotofácil", 12.5, "INATIVO", "bolao_time_design", "26/12/2026")
    assert c.execute("SELECT nome FROM boloes WHERE status='ATIVO'").fetchall() == [("Mega Virada",)]


def test_idempotente_e_liga_por_nome():
    c = _db()
    itens = [{"doc_id": "bolao_mega_virada", "titulo": "Mega Virada", "loteria": "mega"},
             {"doc_id": "bolao_quina_junina", "titulo": "quina junina ", "loteria": "quina"}]
    assert m._boloes_site_para_local(c, itens) == []
    assert c.execute("SELECT firebase_doc_id FROM boloes WHERE nome='Quina Junina'").fetchone()[0] == "bolao_quina_junina"
    assert c.execute("SELECT COUNT(*) FROM boloes").fetchone()[0] == 2
    novo = [{"doc_id": "bolao_x", "titulo": "X", "loteria": "mega"}]
    assert m._boloes_site_para_local(c, novo) == ["X"]
    assert m._boloes_site_para_local(c, novo) == []


def test_total_de_cotas_vem_do_site():
    c = _db()
    m._boloes_site_para_local(c, [{"doc_id": "bolao_time_design", "titulo": "Time Design", "loteria": "mega",
                                   "valorPorCota": 20, "cotasTotais": "9"}], hoje=date(2026, 12, 26))
    assert c.execute("SELECT num_participantes, valor_parcela FROM boloes WHERE nome='Time Design'").fetchone() == (9, 20.0)


def test_total_de_cotas_completa_bolao_ja_ligado_sem_total():
    c = _db()
    item = {"doc_id": "bolao_mega_virada", "titulo": "Mega Virada", "loteria": "mega", "cotasTotais": 12}
    m._boloes_site_para_local(c, [item])
    assert c.execute("SELECT num_participantes FROM boloes WHERE nome='Mega Virada'").fetchone()[0] == 12
    # já tem total aqui: o site não sobrescreve
    m._boloes_site_para_local(c, [{**item, "cotasTotais": 30}])
    assert c.execute("SELECT num_participantes FROM boloes WHERE nome='Mega Virada'").fetchone()[0] == 12


def test_sem_total_de_cotas_continua_zero():
    c = _db()
    m._boloes_site_para_local(c, [{"doc_id": "bolao_y", "titulo": "Y", "loteria": "mega"}])
    assert c.execute("SELECT num_participantes FROM boloes WHERE nome='Y'").fetchone()[0] == 0


def _db_completo():
    c = _db()
    c.executescript("""
        CREATE TABLE pessoas (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, telefone TEXT UNIQUE,
            chave_pix TEXT, observacoes TEXT);
        CREATE TABLE participantes (id INTEGER PRIMARY KEY AUTOINCREMENT, bolao_id INTEGER, pessoa_id INTEGER,
            nome TEXT NOT NULL, telefone TEXT, chave_pix TEXT, valor_esperado REAL DEFAULT 0, observacoes TEXT,
            ativo INTEGER DEFAULT 1, is_adm INTEGER DEFAULT 0);
        CREATE TABLE pagamentos (id INTEGER PRIMARY KEY AUTOINCREMENT, participante_id INTEGER, bolao_id INTEGER,
            mes_referencia TEXT, valor REAL DEFAULT 0, data_pagamento TEXT, depositado INTEGER DEFAULT 0,
            data_deposito TEXT, observacoes TEXT);
        UPDATE boloes SET adm_nome='Elton', adm_paga=1 WHERE nome='Mega Virada';
        INSERT INTO pessoas (nome,telefone) VALUES ('Elton','62999990000');
        INSERT INTO participantes (bolao_id,pessoa_id,nome,telefone,is_adm) VALUES (1,1,'Elton','62999990000',1);
    """)
    return c


def test_traz_tudo_do_site_com_adm_pagante():
    c = _db_completo()
    m._boloes_site_para_local(c, [{"doc_id": "bolao_td", "titulo": "Time Design", "loteria": "mega",
                                   "valorPorCota": 100, "valorParcela": "25", "cotasTotais": "9",
                                   "dataInicio": "2026-12-20", "descricao": "Jogos de 7",
                                   "admParticipa": "paga", "admCotas": "2", "admPagou": "parcela"}],
                              hoje=date(2026, 12, 26))
    b = c.execute("SELECT id,data_inicio,num_participantes,valor_total,valor_parcela,descricao,adm_nome,adm_paga,status "
                  "FROM boloes WHERE nome='Time Design'").fetchone()
    assert b[1:] == ("20/12/2026", 9, 100.0, 25.0, "Jogos de 7", "Elton", 1, "INATIVO")
    p = c.execute("SELECT nome,telefone,valor_esperado,is_adm FROM participantes WHERE bolao_id=?", (b[0],)).fetchone()
    assert p == ("Elton", "62999990000", 200.0, 1)
    assert c.execute("SELECT valor FROM pagamentos WHERE bolao_id=?", (b[0],)).fetchone()[0] == 50.0


def test_adm_isento_vem_do_site():
    c = _db_completo()
    m._boloes_site_para_local(c, [{"doc_id": "bolao_q", "titulo": "Q", "loteria": "mega", "valorPorCota": 20,
                                   "admParticipa": "isento"}])
    assert c.execute("SELECT adm_nome,adm_paga,valor_total,valor_parcela FROM boloes WHERE nome='Q'").fetchone() == ("Elton", 0, 20.0, 20.0)
    assert c.execute("SELECT COUNT(*) FROM participantes WHERE nome='Elton'").fetchone()[0] == 1


def test_corrige_bolao_trazido_pela_v94_sem_mexer_no_que_foi_digitado():
    c = _db()
    # como a v9.4 gravava: valor da cota na parcela e total 0
    c.execute("INSERT INTO boloes (nome,loteria,valor_total,valor_parcela,firebase_doc_id,descricao) "
              "VALUES ('Time Design','Mega-Sena',0,20,'bolao_time_design','Criado no admin do site')")
    item = {"doc_id": "bolao_time_design", "titulo": "Time Design", "loteria": "mega",
            "valorPorCota": 20, "cotasTotais": 9}
    m._boloes_site_para_local(c, [item])
    assert c.execute("SELECT num_participantes,valor_total,valor_parcela FROM boloes WHERE nome='Time Design'").fetchone() == (9, 20.0, 20.0)
    c.execute("UPDATE boloes SET valor_total=150, valor_parcela=50 WHERE nome='Time Design'")
    m._boloes_site_para_local(c, [item])
    assert c.execute("SELECT valor_total,valor_parcela FROM boloes WHERE nome='Time Design'").fetchone() == (150.0, 50.0)
