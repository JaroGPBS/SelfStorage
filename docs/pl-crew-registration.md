# Rejestracja ekip PL — wersja do weryfikacji

Link: /rejestracja/. Wspólna domena z aplikacją. Rejestracja i odbiór PIN-u w tej samej przeglądarce/profilu PWA; osobny profil iOS może nie współdzielić localStorage. Nie ma Web Push ani odpytywania w tle.

Przed aktywacją: D1 staging z istniejącymi migracjami, wykonaj db/20-pl-crew-registration.sql; PL_CREW_REGISTRATION_ENABLED=true w środowisku testowym; istniejące PIN_PEPPER i PANEL_SESSION_SECRET bez zmian. Nie dodawaj nowego klucza ani nie zmieniaj produkcyjnych sekretów. Wyłącznik blokuje publiczną rejestrację, listę/akceptację oraz samodzielną zmianę PIN-u. Upewnij się, że środowisko preview nie jest połączone z produkcyjną D1.

Jeden symbol = jedno konto; symbol jest obecnie kluczem tras. Brak automatycznego wiązania z istniejącym kontem. Nie tworzyć duplikatów ani nie zmieniać sposobu przypisywania tras. W razie potrzeby wielu osób na ekipę potrzebny jest odrębny model członkostwa.

PIN jest wyliczany z losowego nonce i sekretu serwerowego, sprawdzany przez istniejący HMAC. Brak jawnego PIN-u w D1. Odbiór można powtórzyć do potwierdzenia zapamiętania, maks. 14 dni, jeżeli PIN nadal aktualny. Po potwierdzeniu nonce jest usuwany. Po zmianie/resetowaniu PIN-u dotychczasowe sesje wygasają. Odbiór przez token 256-bit zapisany lokalnie; po utracie pamięci urządzenia administrator resetuje PIN istniejącym narzędziem.

Przed produkcją: test rejestracji i powtórzenia utraconego żądania, odrzucenia, kolizji symbolu i PIN-u, równoległej akceptacji/odrzucenia, uprawnień, odbioru po utracie odpowiedzi, zmiany PIN-u i wylogowania, prób nadużyć, resetu ADMIN, istniejących loginów PL/FR/Office, Safari/iOS, Chrome/Android i cache. Uzupełnić zatwierdzoną klauzulę informacyjną RODO i retencję zgłoszeń zgodnie z polityką firmy; krótka informacja w formularzu nie zastępuje pełnej klauzuli. Nie włączać produkcji przed weryfikacją.