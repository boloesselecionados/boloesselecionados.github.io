"""v9.1: bolão da premiação vem do próprio formulário, padrão "Nenhum"."""
import bolao_pro_v3 as m


def test_itens_comecam_com_nenhum():
    itens = m._prem_itens_bolao([{"id": 3, "nome": "Mega da Virada 2026"}])
    assert itens == [m.PREM_SEM_BOLAO, "Mega da Virada 2026 (ID: 3)"]


def test_nenhum_vira_none():
    assert m._prem_bolao_id(m.PREM_SEM_BOLAO) is None
    assert m._prem_bolao_id("") is None
    assert m._prem_bolao_id(None) is None


def test_item_vira_id():
    assert m._prem_bolao_id("Super Lotofácil 2 (ID: 11)") == 11
    # nome com número entre parênteses não confunde
    assert m._prem_bolao_id("Bolão (ID: 9) reserva (ID: 12)") == 12
