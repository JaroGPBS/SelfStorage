# Belleville — naprawiona maszyna NOK → OK

Po zapisie naprawy w Service Locker v0.1.103 prywatna metoda RPC `RepairStock.applyRepair` może od razu zapisać istniejący rodzaj zdarzenia magazynowego `MODULE_REPAIR_BATCH`. Zapas części, PZ/WZ i liczba fizycznych modułów nie zmieniają się. Zdarzenie zawiera identyfikator naprawy, pełny numer seryjny i czas zakończenia. Nie zmieniamy historycznych rekordów.

## Aktywacja

1. Zweryfikuj kopię bieżącej produkcyjnej D1 Storage i wdrożenie aktualnych wersji obu aplikacji. Nie twórz nowej bazy.
2. Pages Storage: istniejący Service Binding `FSERWIS_STATUS` → `fserwis-office`, entrypoint `StorageStatus`. Po odświeżeniu widoku maszyn oraz przed WZ danego numeru Storage uzgadnia zapisane naprawy. Nie ma cyklicznego odpytywania.
3. Dla natychmiastowego zapisu również bez otwartego Storage wdroż osobnego, niepublicznego Workera z `wrangler.belleville-repair-sync.example.toml`, po zastąpieniu przykładowego ID rzeczywistym ID tej samej D1 Storage. Nazwa `gpbs-belleville-repair-sync`; entrypoint `RepairStock`; binding D1 `DB`. Nie udostępniaj publicznej trasy.
4. W Workerze Service Locker dodaj prywatny Service Binding `GPBS_REPAIR_SYNC` → `gpbs-belleville-repair-sync`, entrypoint `RepairStock`. Zachowaj istniejące bindingi i sekrety. Wdróż ponownie jeśli wymagane.

## Zachowanie

- Tylko zapisana rzeczywista naprawa oraz dokładny pełny SN na stanie Belleville NOK.
- Modułu nieobecnego nie dopisujemy, starsza naprawa nie zmienia nowego stanu NOK, a powtórzenie nie tworzy drugiego zdarzenia.
- Uzgadnianie nie obejmuje historycznych rekordów importowanych z arkuszy. Przy nierozstrzygalnej dacie lub niedostępności integracji nie zgadujemy; naprawa pozostaje zapisana w Service Locker, Storage pokazuje aktualny własny stan.
- Dla otwarcia MagBelleville z 30.11.2026 automatyczna zmiana następuje dopiero po zakończeniu rezerwowanych importów historii PZ/WZ/ZE.
- Sprawdź najpierw rzeczywistą nową naprawę i porównaj ten sam SN w obu systemach; nie wprowadzaj fikcyjnych danych na produkcji.
