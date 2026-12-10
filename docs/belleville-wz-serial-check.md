# Belleville WZ – ostrzeżenie o numerze seryjnym

Przy wejściu do WZ jeden odczyt listy numerów w bieżącym stanie; tylko w pamięci, bez zapisu do localStorage i bez odpytywania dla każdego skanu. Uwzględnia lokalne PZ tej wizyty i pomija inne numery już wpisane do WZ przy doborze sugestii. Podobieństwo = identyczna część po ukośniku, inny dwu- lub czterocyfrowy rok. Wielu kandydatów nie oznacza pewnego dopasowania. Brak automatycznej korekty.

Przy zatwierdzaniu numeru spoza stanu: Wróć i sprawdź / Dodaj mimo to. Brak połączenia nie blokuje dodania; przy zapisie serwer porównuje aktualny stan, zapisuje sugestię w zdarzeniu WZ i przekazuje ją do rozbieżności Office. Stan magazynowy nie zmienia się dla sugerowanego numeru, tylko dla dokładnie wydanego numeru. Historyczne zdarzenia bez pola wzSerialSuggestions zachowują poprzednią treść rozbieżności. Bez migracji D1.
