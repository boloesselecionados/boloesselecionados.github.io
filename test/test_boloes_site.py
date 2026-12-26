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
