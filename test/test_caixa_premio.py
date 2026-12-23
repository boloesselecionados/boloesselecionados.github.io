"""v9.2: prêmio novo -> Caixa por Loteria (com saída do que foi usado)."""
import sqlite3
from datetime import date
import bolao_pro_v3 as m


def _db():
    c = sqlite3.connect(":memory:")
    c.executescript("""
        CREATE TABLE premiacoes (id INTEGER PRIMARY KEY, bolao_id INTEGER, loteria TEXT, concurso TEXT,
            data_sorteio TEXT, valor_premio REAL, descricao TEXT, data_registro TEXT, origem_doc_id TEXT,
            caixa_status TEXT DEFAULT 'antigo');
        CREATE TABLE reserva_caixa (id INTEGER PRIMARY KEY, bolao_id INTEGER, loteria TEXT, tipo TEXT,
            valor REAL, descricao TEXT, data_movimento TEXT, premiacao_id INTEGER);
        INSERT INTO reserva_caixa (loteria,tipo,valor) VALUES ('Lotofácil','ENTRADA',100),('Lotofácil','SAÍDA',30),
            ('Mega-Sena','ENTRADA',50);
        INSERT INTO premiacoes (id,loteria,concurso,valor_premio) VALUES (1,'Lotofácil','3805',80);
        INSERT INTO premiacoes (id,loteria,concurso,valor_premio,caixa_status) VALUES (2,'Lotofácil','3830',40,'pendente');
        INSERT INTO premiacoes (id,loteria,concurso,valor_premio,caixa_status) VALUES (3,'Mega-Sena','3077',25.5,'pendente');
    """)
    return c


def test_saldos():
    assert m._caixa_saldos(_db()) == {"Lotofácil": 70, "Mega-Sena": 50}


def test_so_pendentes_perguntam():
    assert [r[0] for r in m._premios_pendentes_caixa(_db())] == [2, 3]


def test_lancar_sem_usar():
    c = _db()
    assert m._caixa_lancar_premio(c, 2, hoje=date(2026, 12, 23))
    assert m._caixa_saldos(c)["Lotofácil"] == 110
    assert c.execute("SELECT caixa_status FROM premiacoes WHERE id=2").fetchone()[0] == "lancado"
    assert c.execute("SELECT tipo,valor,descricao,data_movimento,premiacao_id FROM reserva_caixa WHERE premiacao_id=2"
                     ).fetchall() == [("ENTRADA", 40, "Prêmio Lotofácil 3830", "23/12/2026", 2)]


def test_lancar_usando_parte_da_caixa():
    c = _db()
    assert m._caixa_lancar_premio(c, 3, usado=20, lot_usado="Lotofácil")
    s = m._caixa_saldos(c)
    assert s["Mega-Sena"] == 75.5 and s["Lotofácil"] == 50


def test_nao_lanca_duas_vezes_nem_antigo():
    c = _db()
    assert m._caixa_lancar_premio(c, 2)
    assert not m._caixa_lancar_premio(c, 2)
    assert not m._caixa_lancar_premio(c, 1)  # antigo
    assert c.execute("SELECT COUNT(*) FROM reserva_caixa WHERE premiacao_id IS NOT NULL").fetchone()[0] == 1


def test_ignorar():
    c = _db()
    m._caixa_ignorar_premio(c, 3)
    assert [r[0] for r in m._premios_pendentes_caixa(c)] == [2]
    assert m._caixa_saldos(c)["Mega-Sena"] == 50


def test_desfazer_volta_a_perguntar():
    c = _db()
    m._caixa_lancar_premio(c, 3, usado=20, lot_usado="Lotofácil")
    assert m._caixa_desfazer_premio(c, 3) == 2
    assert m._caixa_saldos(c) == {"Lotofácil": 70, "Mega-Sena": 50}
    assert [r[0] for r in m._premios_pendentes_caixa(c)] == [2, 3]


def test_aviso_mesmo_concurso():
    c = _db()
    c.execute("INSERT INTO premiacoes (id,loteria,concurso,valor_premio,data_registro) VALUES (4,'Lotofácil','3830',40,'x')")
    assert [r[0] for r in m._premios_mesmo_concurso(c, 2)] == [4]
    assert m._premios_mesmo_concurso(c, 3) == []
