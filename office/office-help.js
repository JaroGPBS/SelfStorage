/* GPBS Storage — practical Office instructions. */
window.GPBSOfficeHelp={
  "plMarketHome": {
    "title": "GPBS Storage – Polska",
    "sections": [
      {
        "title": "Cel systemu",
        "text": "Kontrola obiegu części od wydania z InPost, poprzez realizację tras montażowych, aż do rozliczenia zużycia i zwrotów. System łączy biuro w Tychach, ekipy oraz magazyn w jednej ewidencji."
      },
      {
        "title": "Przebieg procesu",
        "items": [
          "Dokumenty wydania z InPost trafiają do biura w Tychach. Pracownik wprowadza dane trasy, lokalizacje, moduły i części (ręcznie lub z pomocą odczytu zdjęcia dokumentu), sprawdza poprawność danych i przypisuje trasę do ekipy.",
          "Ekipa w aplikacji mobilnej potwierdza rzeczywisty odbiór części i zgłasza ewentualne rozbieżności. Biuro weryfikuje zgłoszone ilości.",
          "Po wykonaniu trasy ekipa rozlicza wykorzystane części oraz pozostałe ilości, wskazując zwrot do InPost, magazynu Tychy lub pozostawienie na samochodzie.",
          "Zwrot do InPost zatwierdza biuro. Zwrot do Tychów przyjmuje magazynier w aplikacji mobilnej, określając ilości OK i NOK. Zatwierdzenie aktualizuje stan magazynowy i tworzy dokument PZ.",
          "Niezależne dostawy i wydania magazynu Tychy są rejestrowane przez magazyniera jako PZ i WZ."
        ]
      },
      {
        "title": "Kontrola i bilans",
        "text": "Office umożliwia kontrolę aktualnych i zakończonych tras, przyjęć, wydań, inwentaryzacji oraz stanów magazynowych. Bilans pokazuje ilości wydane, wykorzystane, zwrócone, pozostające w trasach i na samochodach oraz porównuje oczekiwany stan magazynu Tychy ze stanem zapisanym w ewidencji. Rozbieżności można analizować na podstawie powiązanych dokumentów i historii tras."
      },
      {
        "title": "Współpraca aplikacji",
        "text": "Biuro obsługuje dokumenty i kontroluje rozliczenia, ekipy potwierdzają odbiór i rozliczają trasy, a magazynier rejestruje rzeczywiste ruchy magazynowe. Zatwierdzone operacje trafiają do wspólnej bazy danych. Przycisk Synchronizuj pozwala pobrać aktualne dane do Office."
      },
      {
        "title": "Pozostałości na samochodach",
        "items": [
          "Ekipa może także pozostawić niewykorzystane części na samochodzie, wskazując „Samochód” w raporcie końcowym. W Stanach samochodowych → Trasy są widoczne rzeczywiste pozostałości każdej ekipy.",
          "Zwykłe PZ od dokładnego symbolu ekipy w Tychach automatycznie rozlicza jej pozostałości, do wysokości stanu danej części. PZ od InPost lub innego dostawcy nie zmniejsza samochodu. Bilans rozróżnia części w trasach i na samochodach.",
          "Nie należy mylić ewidencji pozostałości tras z demonstracyjnymi widokami Ekipy, Zestawienie zbiorcze i Transfery."
        ]
      }
    ]
  },
  "carriers": {
    "title": "Przewoźnicy — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Tutaj znajduje się wspólna lista firm transportowych. Zapisane dane wykorzystujemy przy przygotowywaniu dokumentów CMR, aby nie wpisywać za każdym razem nazwy, adresu oraz danych tekstowych do pola 23 CMR."
      },
      {
        "title": "Dodawanie i edycja",
        "items": [
          "Kliknij „+ Dodaj przewoźnika”, wpisz nazwę i adres firmy oraz opcjonalne dane do pola 23 CMR, a następnie kliknij „Zapisz”.",
          "Aby poprawić dane, wybierz firmę z listy po lewej stronie, zmień potrzebne informacje i zapisz.",
          "Przycisk „Usuń przewoźnika” usuwa wybraną firmę po potwierdzeniu."
        ]
      },
      {
        "title": "Dane do pola 23 CMR",
        "items": [
          "W polu „Dane do pola 23 CMR (opcjonalnie)” wpisz lub wklej zwykły tekst zawierający dane identyfikacyjne przewoźnika, np. nazwę, adres i NIP. Możesz użyć kilku wierszy (maksymalnie 400 znaków).",
          "Kliknij „Zapisz”, aby zachować dane. Aby je zmienić lub usunąć, popraw albo wyczyść tekst i ponownie zapisz.",
          "W Wydaniach (WZ) otwórz CMR i wybierz przewoźnika. Nazwa i adres trafiają do pola 16, a osobny zapisany tekst do pola 23. Puste pole pozostawia miejsce na podpis bez dodatkowego tekstu.",
          "Tekst jest wyśrodkowany, a czcionka dopasowuje się do dostępnego miejsca. Jeśli treść jest za długa, skróć ją w katalogu przewoźników i otwórz ponownie CMR. Sprawdź podgląd przed wydrukiem.",
          "Nie używamy już obrazów pieczątek przewoźników. Kierowca składa odręczny podpis w pozostawionym miejscu. Zarchiwizowane, zablokowane dokumenty CMR pozostają bez zmian."
        ]
      },
      {
        "title": "Uprawnienia",
        "text": "Na koncie administratora JJ możesz dodawać, edytować i usuwać przewoźników oraz zmieniać ich dane do pola 23 CMR. Pozostali uprawnieni użytkownicy Office Francja mogą korzystać z zapisanych danych, ale nie mogą ich edytować."
      }
    ]
  },
  "bellevilleLabels": {
    "title": "Druk etykiet — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Przygotowywanie i drukowanie etykiet modułów OK i NOK oraz części magazynowych. Po lewej wybierasz pozycje i ilości, a w podglądzie sprawdzasz wygląd etykiet przed wydrukiem. Wydruk sam w sobie nie zmienia stanów magazynowych."
      },
      {
        "title": "Moduły — kolejka wydruku",
        "items": [
          "W zakładce „Moduły” wyświetlane są pozycje oczekujące na wydruk: data przyjęcia, typ, numer seryjny i status OK lub NOK.",
          "Zaznacz pojedyncze moduły lub użyj „Zaznacz wszystkie” i „Odznacz wszystkie”. Podgląd oraz liczba etykiet aktualizują się po zmianie wyboru.",
          "Aby ponownie wydrukować etykietę modułu, wpisz jego numer seryjny w wyszukiwarce wewnątrz zakładki Moduły. Wybierz „+ Dodaj do wydruku” przy znalezionej pozycji. Moduł będący już w kolejce ma oznaczenie „Na liście”."
        ]
      },
      {
        "title": "Wydruk modułów OK i NOK",
        "items": [
          "OK i NOK: „Drukuj etykiety” otwiera duży szablon A4 poziomo, po cztery etykiety na stronie (układ 2 × 2). Etykieta zawiera logo, datę przyjęcia, typ, S/N, odpowiedni status OK lub NOK oraz QR z numerem seryjnym. Dla NOK dodatkowo podawany jest numer trasy.",
          "OK: „Drukuj QR OK” otwiera oddzielny wydruk A4 pionowo. Etykiety zawierają QR i numer seryjny; trzy w rzędzie, maksymalnie 21 na stronie. Po każdej stronie etykiet generowana jest strona z liniami do taśmy dwustronnej. Podgląd pokazuje wyłącznie przód.",
          "Zaznaczone moduły OK pojawiają się w obu podglądach. Wydrukuj duże etykiety, małe QR OK lub oba formaty zależnie od potrzeb. Moduły NOK pozostają wyłącznie w dużym szablonie. Ustaw odpowiednią orientację, format A4, skalę 100% oraz wyłącz nagłówki i stopki przeglądarki. Dla QR OK użyj druku dwustronnego, jeżeli chcesz uzyskać linie na odwrocie."
        ]
      },
      {
        "title": "Zatwierdzanie wydruku modułów",
        "items": [
          "Po sprawdzeniu, że wszystkie wybrane etykiety rzeczywiście zostały wydrukowane, kliknij „Zatwierdź wydruk” i potwierdź komunikat. Zaznaczone pozycje znikną z kolejki oczekujących.",
          "Samo otwarcie okna drukowania nie zatwierdza etykiet. Jeśli druk został anulowany lub nie powiódł się, nie zatwierdzaj kolejki.",
          "Usunięcie pozycji z kolejki nie usuwa modułu z ewidencji. Ponowny wydruk jest dostępny przez wyszukiwanie S/N."
        ]
      },
      {
        "title": "Etykiety części",
        "items": [
          "W zakładce „Etykiety części” znajduje się katalog części Belleville. W kolumnie „Do wydruku” podaj liczbę kopii dla wybranych części (od 0 do 20). Zero lub puste pole usuwa pozycję z kolejki. Enter zatwierdza ilość i przechodzi do następnego pola.",
          "Możesz również otworzyć szczegóły części w stanach magazynowych Belleville i użyć „Dodaj do druku”. Każde kliknięcie dodaje jedną kopię, maksymalnie 20.",
          "Do wydruku wymagany jest indeks GPBS. Etykieta zawiera nazwę, indeks, QR z indeksem, logo oraz zdjęcie, jeśli jest dostępne. Wydruk: A4 poziomo, cztery etykiety na stronie.",
          "Kliknij „Drukuj etykiety” po sprawdzeniu podglądu. Kolejka części nie jest automatycznie czyszczona po wydruku; zmień ilości, aby przygotować następny zestaw. Kolumna „Ostatni wydruk” nie prowadzi obecnie historii."
        ]
      },
      {
        "title": "Zapis danych",
        "text": "Katalog części jest odczytywany z danych Belleville lub wspólnego katalogu FR. Lista modułów korzysta z ewidencji przyjęć Belleville. Dodanie lub zatwierdzenie pozycji zapisuje status kolejki w D1. Wybieranie etykiet, ustawianie ilości i podgląd nie zapisują stanów magazynowych. Kolejka części pozostaje w pamięci bieżącej sesji."
      }
    ]
  },
  "bellevilleOrders": {
    "title": "Do zamówienia — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Kontrola zapasów części Belleville i przygotowywanie zapotrzebowania dla biura. Możesz określić indywidualne minimum każdej części, sprawdzić, które pozycje wymagają uzupełnienia, i ręcznie przygotować listę ilości do zamówienia. Zakładka nie składa zamówienia u dostawcy ani nie zmienia stanów magazynowych."
      },
      {
        "title": "Kolumny i wyszukiwanie",
        "items": [
          "Indeks SAP i Nazwa części — identyfikacja pozycji z katalogu.",
          "Stan aktualny — ilość części z wczytanych danych magazynowych; kreska oznacza brak danych o stanie. Ilości pochodzą z ewidencji Belleville.",
          "Minimum — indywidualny próg uzupełnienia zapasu, zapisany oddzielnie od stanów magazynowych.",
          "Status — automatyczna informacja na podstawie minimum i aktualnego stanu.",
          "Zamówić — ilość, którą samodzielnie wpisujesz do projektu zamówienia.",
          "Wyszukiwarka filtruje po indeksie SAP, nazwie lub tekście statusu. Filtrowanie nie usuwa już wpisanych ilości, a dokument obejmuje także wybrane pozycje niewidoczne pod aktualnym filtrem."
        ]
      },
      {
        "title": "Minimum i statusy",
        "items": [
          "Wpisz minimum jako liczbę całkowitą od 0 do 99999. Enter lub opuszczenie zmienionego pola zatwierdza zapis w D1. Puste pole usuwa ustawione minimum; zero jest prawidłowym minimum, a nie pustą wartością.",
          "Do zamówienia (czerwony) — stan jest równy minimum lub niższy.",
          "Stan OK (zielony) — stan jest większy od minimum.",
          "Według potrzeb (niebieski) — minimum nie zostało ustawione.",
          "Brak danych o stanie (szary) — minimum jest ustawione, ale aktualna ilość nie jest dostępna.",
          "Minimum nie wylicza automatycznie ilości do zamówienia. Możesz zamówić również część ze statusem Stan OK lub Według potrzeb."
        ]
      },
      {
        "title": "Przygotowanie zamówienia",
        "items": [
          "W kolumnie „Zamówić” wpisz potrzebne ilości (od 0 do 99999 sztuk). Zero lub puste pole usuwa pozycję z projektu. Uwzględniane są wyłącznie ilości większe od zera.",
          "Licznik „Do zamówienia” pokazuje liczbę wybranych pozycji, a nie sumę sztuk. Przyciski eksportu odblokowują się po wpisaniu co najmniej jednej dodatniej ilości; e-mail wymaga dodatkowego uprawnienia.",
          "Kopiuj zamówienie — kopiuje listę SAP, nazw i ilości do schowka. Jeżeli kopiowanie jest niedostępne, pojawia się pole tekstowe do ręcznego skopiowania.",
          "Generuj PDF — otwiera podgląd projektu zamówienia z logo GPBS, magazynem oraz tabelą SAP, nazw i ilości. Użyj funkcji drukowania i zapisu jako PDF.",
          "Generuj e-mail — na koncie administratora JJ otwiera przygotowanie wiadomości z PDF-em w załączniku. Uzupełnij odbiorcę, sprawdź temat i treść, zapisz wiadomość EML, a następnie otwórz i wyślij ją ręcznie w Outlooku. Sam przycisk nie wysyła poczty."
        ]
      },
      {
        "title": "Zapis danych i dostęp",
        "items": [
          "Katalog części, stany Belleville i ustawienia minimów korzystają z D1.",
          "Minimum jest ustawieniem magazynu i części, zapisywanym w osobnej tabeli D1. Zmiana progu nie zmienia ilości w magazynie.",
          "Edycja minimum wymaga uprawnień do części i rzeczywistego magazynu Belleville. Bez dostępnego magazynu system korzysta ze wspólnego katalogu FR i nie umożliwia edycji minimów. Pozycje bez identyfikatora katalogowego mogą nie pozwolić na zapis minimum.",
          "Ilości zamówienia, wyszukiwanie, licznik i przygotowanie dokumentu działają lokalnie. Projekt pozostaje w pamięci bieżącej sesji i jest zachowany przy ponownym wczytaniu katalogu w tym samym zakresie konta i magazynu, ale odświeżenie całej aplikacji usuwa projekt. Wygenerowanie dokumentu nie czyści ilości.",
          "Nie ma jeszcze historii zamówień ani automatycznego śledzenia realizacji. Zapis minimum to jedyny zapis ustawień z tej zakładki; przygotowanie zamówienia nie tworzy PZ ani WZ."
        ]
      }
    ]
  },
  "bellevilleSupply": {
    "title": "Zaopatrzenie ekipy — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Historia wizyt ekip w magazynie Belleville. Jedna wizyta ZE (np. ZE-0001) obejmuje zarówno zwroty części przez ekipę do magazynu, jak i wydanie części magazynowych ekipie. Nie trzeba szukać tych operacji w dwóch osobnych dokumentach. W Office ta zakładka służy do przeglądania, wyszukiwania i wydruku wizyt."
      },
      {
        "title": "Lista wizyt",
        "items": [
          "Nr — numer dokumentu ZE. Ikona ołówka oznacza, że wizyta zawiera komentarz.",
          "Tydzień, Data i godzina — informacje o terminie wizyty.",
          "Ekipa — zespół, który zwrócił lub odebrał części.",
          "Przyjęto (zielony) i Wydano (niebieski) — liczba różnych pozycji z dodatnią ilością w danym kierunku, a nie liczba sztuk. Ta sama część może być przyjęta i wydana podczas jednej wizyty.",
          "Obsługiwał — pracownik magazynu obsługujący wizytę.",
          "Licznik w prawym górnym rogu pokazuje liczbę wizyt; przy aktywnym filtrze pokazuje liczbę wyników i wszystkich wczytanych wizyt.",
          "Wyszukiwarka obejmuje numer dokumentu, datę, ekipę, magazyniera, magazyn, SAP, nazwę części, komentarz oraz dane rozbieżności. Wynik wyszukiwania pokazuje całą pasującą wizytę."
        ]
      },
      {
        "title": "Szczegóły wizyty",
        "items": [
          "Kliknij „Szczegóły”, aby rozwinąć listę części. „Zwiń” zamyka szczegóły; jednocześnie rozwinięta jest jedna wizyta.",
          "W tabeli szczegółów widać SAP, nazwę części, liczbę sztuk przyjętych i wydanych. Kreska (—) oznacza, że danej części nie przyjęto lub nie wydano podczas wizyty. Wiersz RAZEM sumuje sztuki osobno dla przyjęć i wydań.",
          "Komentarz z wizyty, jeżeli istnieje, znajduje się obok tabeli części. Nieprawidłowości są wyświetlane osobno, wraz z wyjaśnieniem i informacją o osobie, która je zapisała."
        ]
      },
      {
        "title": "Rozbieżności magazynowe",
        "items": [
          "Jeżeli zapis wizyty zawiera nieprawidłowości, np. wydano więcej części, niż wynosił stan przed wydaniem, system pokazuje szczegóły rozbieżności.",
          "Administrator JJ może użyć „Wyjaśnij” w powiadomieniach i zapisać osobne wyjaśnienie. Wyjaśnienie nie zastępuje zwykłego komentarza ani nie zmienia ilości na dokumencie.",
          "Po zapisaniu wyjaśnienia powiadomienie o oczekującej rozbieżności znika, a treść pozostaje w szczegółach wizyty i na wydruku."
        ]
      },
      {
        "title": "Drukowanie dokumentu ZE",
        "items": [
          "Przycisk „Drukuj” otwiera podgląd A4 w pionie. Dokument zawiera logo GPBS, numer ZE, magazyn, tydzień, datę, ekipę i pracownika obsługującego.",
          "Wydruk obejmuje wszystkie pozycje, ilości przyjęte i wydane, podsumowanie liczby pozycji, oddzielne nieprawidłowości oraz komentarz, jeśli występują.",
          "Na dole pozostaje miejsce na odręczne uwagi i podpisy magazyniera oraz przedstawiciela ekipy. W oknie drukowania można wydrukować dokument lub zapisać go jako PDF."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "items": [
          "Historia korzysta z ewidencji D1 Belleville.",
          "Użyj synchronizacji Office, aby pobrać zmiany zapisane na innym urządzeniu.",
          "Wyszukiwanie, licznik, rozwijanie szczegółów i druk pracują na wczytanych danych lokalnie. Odczyt danych odbywa się przy wejściu do zakładki lub jej odświeżeniu; zapis wyjaśnienia jest odrębną operacją w D1."
        ]
      }
    ]
  },
  "bellevilleInventory": {
    "title": "Inwentaryzacje — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Tutaj możesz przeglądać historię zapisanych inwentaryzacji części i modułów w magazynie Belleville. Jest to podgląd wyników, a nie formularz do przeprowadzenia nowej inwentaryzacji. Najnowsze zapisy znajdują się na górze listy."
      },
      {
        "title": "Lista inwentaryzacji",
        "items": [
          "Numer — identyfikator inwentaryzacji. Numery części zaczynają się od INV-PART-, a modułów od INV-.",
          "Data i godzina — termin zapisania inwentaryzacji.",
          "Typ — Części lub Moduły, zależnie od zakresu inwentaryzacji.",
          "Wykonał — osoba, która wykonała i zapisała inwentaryzację.",
          "Pozycje — liczba części (wierszy z indeksami) lub modułów (wierszy z numerami seryjnymi) uwzględnionych w inwentaryzacji. W przypadku części nie jest to suma sztuk.",
          "Licznik na dole tabeli pokazuje liczbę inwentaryzacji pasujących do aktualnego wyszukiwania."
        ]
      },
      {
        "title": "Wyszukiwanie i szczegóły",
        "items": [
          "Wyszukiwarka pozwala znaleźć inwentaryzację według numeru, daty, osoby wykonującej lub danych zapisanych pozycji, np. indeksu SAP, nazwy części, typu modułu lub numeru seryjnego.",
          "Kliknij „Szczegóły” przy wybranej inwentaryzacji, aby rozwinąć tabelę wyników. Kliknij „Zwiń”, aby ją zamknąć. Jednocześnie można rozwinąć jedną inwentaryzację.",
          "Jeżeli wyszukiwanie nie znajduje pasujących zapisów lub historia jest pusta, tabela pokazuje komunikat „Brak inwentaryzacji”. Wyczyść pole wyszukiwania, aby ponownie zobaczyć całą wczytaną historię."
        ]
      },
      {
        "title": "Inwentaryzacja części",
        "items": [
          "Indeks SAP i Część — identyfikacja policzonej części.",
          "Przed — ilość zapisana w ewidencji przed inwentaryzacją.",
          "Policzono — ilość wpisana jako wynik liczenia.",
          "Różnica — ilość policzona minus ilość zapisana przed inwentaryzacją. Przykład: przed 10 szt., policzono 8 szt., różnica −2 szt.",
          "Wartość ujemna oznacza niedobór, dodatnia nadwyżkę, a zero zgodność policzonej ilości ze stanem zapisanym wcześniej.",
          "Zapis inwentaryzacji aktualizuje stan wskazanych części w ewidencji. Samo otwarcie szczegółów nie zmienia stanów."
        ]
      },
      {
        "title": "Inwentaryzacja modułów",
        "items": [
          "Tabela szczegółów pokazuje typ modułu, numer seryjny i stan OK lub NOK zapisany podczas inwentaryzacji.",
          "Jeden wiersz odpowiada jednemu modułowi. Jest to lista modułów uwzględnionych w danej inwentaryzacji, a nie aktualny stan magazynu na dzień przeglądania historii.",
          "Zapisana inwentaryzacja modułów zastępuje wcześniejszą listę modułów w ewidencji Belleville. Otwarcie historii nie zmienia tej listy.",
          "Obecny widok szczegółów modułów nie pokazuje oddzielnego porównania modułów dodanych i brakujących."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "items": [
          "Historia korzysta z ewidencji D1 Belleville. Zapisane inwentaryzacje aktualizują stany magazynowe.",
          "Synchronizacja Office ponownie pobiera aktualne dane.",
          "Wyszukiwanie i rozwijanie szczegółów odbywają się lokalnie, na wcześniej pobranych danych, bez kolejnego odczytu D1. Przeglądanie historii nie zapisuje danych."
        ]
      }
    ]
  },
  "bellevilleIssues": {
    "title": "Wydania (WZ) — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Historia wydań zewnętrznych modułów i części z magazynu Belleville, np. załadunku samochodu na trasę. Dokument WZ powstaje po zapisaniu operacji wydania w aplikacji magazynowej. Office umożliwia przeglądanie dokumentów, przygotowanie wydruku WZ i CMR. Nie służy do ponownego wydawania towaru ani edycji zapisanych ilości."
      },
      {
        "title": "Lista dokumentów WZ",
        "items": [
          "Numer WZ — identyfikator dokumentu. Dokumenty mają numery WZ-XXXX. Ikona ołówka informuje o dodatkowym komentarzu zapisanym w dokumencie.",
          "Tydz. — numer tygodnia, w którym wykonano operację. Trasa — oznaczenie trasy transportowej.",
          "Data i godzina — termin wydania. Domyślnie dokumenty są posortowane malejąco według numeru WZ. Kliknij strzałkę w nagłówku wybranej kolumny, aby sortować według numeru, tygodnia, trasy, daty, liczby modułów, pozycji części lub magazyniera. Kolejne kliknięcie odwraca kierunek. Sortowanie działa lokalnie.",
          "Moduły — łączna liczba wydanych modułów w sztukach. Części — liczba pozycji na liście części, nie suma wydanych sztuk.",
          "Wydał — magazynier lub inny uprawniony pracownik, który zapisał wydanie.",
          "Licznik na dole pokazuje liczbę dokumentów pasujących do wyszukiwania oraz liczbę wszystkich wczytanych dokumentów WZ."
        ]
      },
      {
        "title": "Wyszukiwanie i szczegóły",
        "items": [
          "Możesz szukać według numeru WZ, tygodnia, trasy, daty w formacie RRRR-MM-DD, godziny, przewoźnika, kierowcy, tablicy rejestracyjnej, pracownika, typu lub numeru seryjnego modułu, indeksu SAP, nazwy części, komentarza i informacji o rozbieżnościach.",
          "Wyszukiwarka pokazuje cały pasujący dokument, nawet gdy wpisany numer seryjny lub część dotyczy tylko jednej pozycji.",
          "Kliknij „Szczegóły”, aby rozwinąć dokument; „Zwiń” zamyka jego podgląd. Jednocześnie rozwinięty jest jeden dokument.",
          "W szczegółach widać przewoźnika, kierowcę, pracownika wydającego, pojazd, naczepę, datę i dodatkowe informacje. Administrator JJ może edytować komentarz piórem w kafelku oraz usunąć bieżącą WZ po potwierdzeniu. Jej rzeczywisty ruch jest cofany, o ile nie ma późniejszych operacji.",
          "Moduły są pogrupowane według typu i statusu, a każda grupa zawiera liczbę sztuk i numery seryjne. Status pochodzi z zapisu wydania, a nie z aktualnego stanu magazynowego. Status NIEUSTALONY może wystąpić, gdy modułu nie było w ewidencji.",
          "Części są wyświetlane osobno: indeks SAP, nazwa i liczba wydanych sztuk. Jeśli podczas tej samej wizyty zapisano również przyjęcie, przycisk „Zobacz powiązaną PZ” pozwala przejść do odpowiedniego dokumentu przyjęcia."
        ]
      },
      {
        "title": "Rozbieżności magazynowe",
        "items": [
          "Wydanie może zawierać rozbieżności, np. wydano więcej części, niż było w ewidencji, lub moduł nie znajdował się na stanie. Przy wydaniu ponad stan ilość części w ewidencji nie spada poniżej zera.",
          "Nieprawidłowości są wyświetlane oddzielnie od zwykłego komentarza. Administrator JJ może użyć „Wyjaśnij” w powiadomieniach i zapisać osobne wyjaśnienie. Zapis wyjaśnienia nie zmienia ilości na WZ.",
          "Po zapisaniu wyjaśnienia powiadomienie znika; treść wyjaśnienia pozostaje w szczegółach i na wydruku."
        ]
      },
      {
        "title": "Drukowanie dokumentu WZ",
        "items": [
          "Kliknij „Drukuj” w wierszu dokumentu lub „Podgląd wydruku WZ” w szczegółach. Otworzy się podgląd dokumentu Wydanie zewnętrzne w formacie A4.",
          "Wydruk zawiera logo GPBS, numer WZ, trasę, tydzień, datę, dane transportowe, listę modułów i części, nieprawidłowości z wyjaśnieniami oraz dodatkowe informacje.",
          "Na dole pozostaje miejsce na odręczne uwagi i podpis magazyniera oraz kierowcy. W oknie drukowania możesz wydrukować dokument lub zapisać go jako PDF.",
          "Przed wydrukiem lub wysłaniem sprawdź zgodność dokumentu z wydanym towarem."
        ]
      },
      {
        "title": "Przygotowanie CMR",
        "items": [
          "Kliknij „CMR” przy wybranym WZ. Podgląd korzysta z aktywnego szablonu PDF, ustawionego w panelu Admin → Szablony dokumentów.",
          "Numer WZ, trasa, lista wydawanych modułów i części oraz liczba modułów są uzupełniane z dokumentu WZ. Data załadunku i wystawienia w nowym CMR przyjmują bieżącą datę — sprawdź jej zgodność z rzeczywistym załadunkiem.",
          "Wpisz odbiorcę (pole 2) i miejsce dostawy (pole 3). Możesz również wkleić dwie kolumny skopiowane z Excela i kliknąć „Wstaw adresy do CMR”.",
          "Wybierz przewoźnika z katalogu Belleville. Nazwa, adres, kierowca oraz rejestracje pojazdu i naczepy składają się na pole 16. Osobne dane tekstowe zapisane w katalogu przewoźników trafiają do pola 23; pozostaje miejsce na odręczny podpis.",
          "Możesz poprawić treść pola 16, wykaz modułów i części oraz wagę brutto. Waga jest obliczana na podstawie dostępnych wag katalogowych modułów i części. Pozycje bez wagi katalogowej są pomijane. System wpisuje sumę dostępnych wag wydawanych modułów i części, uwzględniając liczbę sztuk części. Możesz ręcznie uzupełnić oszacowaną wagę pozostałych pozycji. Zawsze zweryfikuj całkowitą wagę brutto przed wydrukiem.",
          "Sprawdź cały podgląd, odbiorcę, adres dostawy, numery seryjne, ilości, wagę, daty i dane przewoźnika. Jeżeli tekst nie mieści się w polu, system blokuje wydruk i wskazuje pola do poprawy."
        ]
      },
      {
        "title": "Zapis CMR, poprawki i ponowny wydruk",
        "items": [
          "Pierwsze „Zapisz i drukuj” zapisuje PDF w archiwum R2 oraz dane i termin blokady w D1. Od pierwszego zapisu rozpoczyna się 60 minut na poprawki, nawet jeśli anulujesz systemowe okno drukowania.",
          "W tym czasie można poprawić dane i użyć „Zapisz poprawkę i drukuj”. Ponowny wydruk bez zmian korzysta z zapisanego PDF, a poprawki nie przedłużają terminu blokady.",
          "Po 60 minutach edycja zostaje zablokowana. Przycisk „Drukuj” umożliwia ponowny wydruk ostatniego zapisanego PDF. Nie można nadpisać zablokowanego dokumentu przez zmianę katalogu przewoźników ani szablonu.",
          "Zapis i wydruk są wstrzymane, jeśli nie można sprawdzić stanu dokumentu, przygotować poprawnego podglądu lub zapisać archiwum R2."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "items": [
          "Historia wydań korzysta z ewidencji D1 Belleville. Zapis wydania aktualizuje stany magazynowe; przeglądanie i druk WZ nie zmieniają ilości.",
          "Użyj synchronizacji Office, aby pobrać aktualne dokumenty. Wyszukiwanie i rozwijanie szczegółów działają na wcześniej wczytanej liście. CMR wymaga połączenia z serwerem do pobrania ustawień, sprawdzenia blokady i archiwizacji. Aktualizowanie podglądu PDF odbywa się lokalnie."
        ]
      }
    ]
  },
  "bellevilleReceipts": {
    "title": "Przyjęcia (PZ) — Belleville",
    "sections": [
      {
        "title": "Do czego służy ta zakładka?",
        "text": "Historia przyjęć modułów i części do magazynu Belleville, np. rozładunku samochodu. Dokument PZ powstaje po zapisaniu operacji przyjęcia w aplikacji magazynowej. W Office możesz przeglądać historię, sprawdzać szczegóły dostaw i drukować potwierdzenia przyjęcia. Nie jest to formularz do zapisywania nowej dostawy."
      },
      {
        "title": "Lista dokumentów PZ",
        "items": [
          "Numer PZ — identyfikator przyjęcia. Dokumenty mają numery PZ-XXXX. Ikona ołówka oznacza, że dokument zawiera dodatkowy komentarz.",
          "Tydz. — numer tygodnia, w którym zapisano przyjęcie. Trasa — oznaczenie trasy transportowej.",
          "Data i godzina — termin zapisania operacji. Domyślnie dokumenty są posortowane malejąco według numeru PZ. Kliknij strzałkę w nagłówku wybranej kolumny, aby sortować według numeru, tygodnia, trasy, daty, liczby modułów, pozycji części lub magazyniera. Kolejne kliknięcie odwraca kierunek. Sortowanie działa lokalnie.",
          "Moduły — liczba modułów zapisanych na dokumencie w sztukach. Części — liczba pozycji na liście części, nie suma sztuk.",
          "Przyjął — pracownik, który zapisał przyjęcie.",
          "Licznik na dole tabeli pokazuje liczbę wyświetlanych dokumentów oraz liczbę wszystkich wczytanych dokumentów PZ."
        ]
      },
      {
        "title": "Wyszukiwanie i szczegóły przyjęcia",
        "items": [
          "Wyszukiwarka obejmuje numer dokumentu, tydzień, trasę, datę w formacie RRRR-MM-DD, godzinę, przewoźnika, kierowcę, tablice rejestracyjne, pracownika, typ i numer seryjny modułu, status, SAP, nazwę części oraz komentarze i rozbieżności.",
          "Jeżeli wpisany numer seryjny lub nazwa części pasuje do jednej pozycji, wyświetlany jest cały dokument zawierający tę pozycję. Wyczyść wyszukiwarkę, aby wrócić do pełnej listy.",
          "Kliknij „Szczegóły”, aby rozwinąć dokument; „Zwiń” zamyka podgląd. Jednocześnie można rozwinąć jeden dokument.",
          "W szczegółach widać przewoźnika, kierowcę, osobę przyjmującą, samochód, przyczepę lub naczepę, datę oraz dodatkowe informacje. Administrator JJ może edytować komentarz piórem w kafelku oraz usunąć bieżącą PZ po potwierdzeniu. Jej rzeczywisty ruch jest cofany, o ile nie ma późniejszych operacji.",
          "Jeżeli podczas tej samej wizyty zapisano również wydanie, przycisk „Zobacz powiązaną WZ” otwiera odpowiedni dokument wydania."
        ]
      },
      {
        "title": "Moduły i części",
        "items": [
          "Moduły są pogrupowane według typu i statusu OK lub NOK z chwili przyjęcia. Przy każdej grupie widać liczbę sztuk oraz wszystkie numery seryjne. Numery seryjne modułów NOK są wyróżnione.",
          "Części są wyświetlane w oddzielnej tabeli: indeks SAP, nazwa części i liczba przyjętych sztuk. Kreska zamiast SAP oznacza brak zapisanego indeksu SAP.",
          "Prawidłowo zapisane przyjęcie zwiększa stan części i wprowadza nowe moduły do ewidencji. Nowo przyjęte moduły trafiają do kolejki etykiet. Jeżeli moduł zostanie wydany, przestaje oczekiwać na etykietę w tej kolejce.",
          "Lista PZ przedstawia zapisane przyjęcie, nie bieżący stan magazynu. Późniejsze wydanie lub korekta modułu nie usuwa pierwotnej pozycji z dokumentu PZ. Korekta modułu pochodzącego z przyjęcia może dopisać do PZ informację o zmianie."
        ]
      },
      {
        "title": "Nieprawidłowości i dodatkowe informacje",
        "items": [
          "Jeżeli przyjęty numer seryjny znajduje się już na stanie, system rejestruje rozbieżność, ale nie dodaje drugiego modułu o tym samym numerze i nie nadpisuje jego dotychczasowego statusu. Taka pozycja nadal może figurować na dokumencie PZ.",
          "Nieprawidłowości są wyświetlane oddzielnie od pola „Dodatkowe informacje”. Jeżeli rozbieżność nie została wyjaśniona, system pokazuje informację „Oczekuje na wyjaśnienie”.",
          "Administrator JJ może kliknąć „Wyjaśnij” w powiadomieniach i zapisać osobne wyjaśnienie. Zapis usuwa powiadomienie o tej nierozliczonej rozbieżności, ale nie usuwa jej z dokumentu i nie zmienia stanu magazynowego.",
          "Treść wyjaśnienia, osoba zapisująca oraz data i godzina pozostają w szczegółach i na wydruku PZ."
        ]
      },
      {
        "title": "Drukowanie potwierdzenia przyjęcia",
        "items": [
          "Kliknij „Drukuj” w wierszu dokumentu lub „Podgląd wydruku PZ” w szczegółach. Otworzy się podgląd potwierdzenia przyjęcia w formacie A4 pionowo.",
          "Wydruk zawiera logo GPBS, numer PZ, trasę, tydzień, datę, dane transportowe i pracownika przyjmującego.",
          "W tabelach znajdują się moduły pogrupowane według typu i statusu oraz części z ilościami. Wydruk obejmuje także nieprawidłowości, wyjaśnienia i dodatkowe informacje.",
          "Na dole pozostaje miejsce na odręczne uwagi i podpisy kierowcy przekazującego oraz magazyniera przyjmującego. Możesz wydrukować dokument lub zapisać go jako PDF w oknie drukowania.",
          "Przed wydrukiem lub wysłaniem sprawdź zgodność dokumentu z przyjętym towarem."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "items": [
          "Historia przyjęć korzysta z ewidencji D1 Belleville. Zapis przyjęcia aktualizuje stany magazynowe.",
          "Użyj synchronizacji Office, aby pobrać aktualne dokumenty. Wyszukiwanie, rozwijanie szczegółów i przygotowanie wydruku PZ odbywają się na wcześniej wczytanych danych, bez kolejnego odczytu D1. Zapis wyjaśnienia wymaga komunikacji z serwerem."
        ]
      }
    ]
  },
  "bellevilleStockSum": {
    "title": "Stany magazynowe — SUMA — Belleville",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Zbiorcze zestawienie liczby modułów OK i NOK aktualnie znajdujących się w ewidencji magazynu Belleville. Nie jest to historia przyjęć i wydań ani zestawienie stanów części. Ilości pochodzą z ewidencji D1 Belleville."
      },
      {
        "title": "Tabela i grupy modułów",
        "items": [
          "Typ modułu — nazwa typu z katalogu, w odpowiedniej grupie. Grupy i typy pochodzą z aktualnego katalogu; aktywne typy bez modułów również są widoczne.",
          "OK — liczba modułów ze statusem OK. NOK — liczba modułów ze statusem NOK. SUMA — łączna liczba modułów OK i NOK danego typu.",
          "Wiersz ŁĄCZNIE i licznik na dole pokazują sumę sztuk dla aktualnie wyświetlanych grup. Po wybraniu konkretnej grupy nie jest to suma całego magazynu.",
          "Przyciski grup zawężają zestawienie do wybranej grupy. Ponownie kliknij główną zakładkę SUMA, aby wrócić do wszystkich grup.",
          "Grupa NIEPRZYPISANE pojawia się, jeśli ewidencja zawiera moduły bez dopasowania do aktualnego katalogu. Takie moduły nie są pomijane."
        ]
      },
      {
        "title": "Eksport i ręczne dodawanie",
        "items": [
          "Kliknij „Eksport”, zaznacz OK, NOK lub oba stany, wybierz jedną lub kilka grup (możesz zaznaczyć wszystkie), kliknij „Dalej”, a następnie wybierz typy modułów. Na drugim etapie widoczna jest liczba sztuk oraz licznik wybranych modułów.",
          "„Pobierz Excel (.xlsx)” zapisuje typy modułów poziomo, w grupach zgodnych z katalogiem. Przy wyborze obu stanów plik zawiera dwa arkusze: OK oraz NOK, z ilościami i numerami seryjnymi pod odpowiednimi typami. Typy o zerowym stanie w danym arkuszu są pomijane.",
          "Administrator JJ może użyć przycisku „+”, aby ręcznie dodać moduł: numer seryjny, typ z katalogu oraz status OK lub NOK. Zapis dotyczy ewidencji magazynowej i nie tworzy PZ. Dodany moduł będzie oznaczony gwiazdką na liście numerów seryjnych."
        ]
      },
      {
        "title": "Aktualność danych",
        "items": [
          "Przełączanie pomiędzy załadowanymi widokami SUMA, MODUŁY OK i MODUŁY NOK, wybór grupy i eksport korzystają z tej samej listy wczytanej do pamięci.",
          "Aby sprawdzić zmiany wykonane na innym urządzeniu, użyj synchronizacji Office."
        ]
      }
    ]
  },
  "bellevilleStockOk": {
    "title": "Stany magazynowe — MODUŁY OK — Belleville",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Lista numerów seryjnych modułów oznaczonych aktualnie w ewidencji jako OK. Widok przedstawia stan magazynowy, a nie wszystkie moduły kiedykolwiek przyjęte. Korzysta z ewidencji D1 Belleville."
      },
      {
        "title": "Lista i wyszukiwanie",
        "items": [
          "Moduły są podzielone na grupy katalogowe, a w każdej grupie typy mają własne kolumny. Nagłówek kolumny pokazuje liczbę wszystkich modułów OK danego typu w wybranej grupie, nawet gdy wyszukiwanie ogranicza listę.",
          "Każdy numer seryjny oznacza jeden moduł. Pusta komórka nie oznacza dodatkowego modułu ani braku danych o konkretnym numerze.",
          "Wybierz grupę, aby zawęzić listę. Ponowne kliknięcie głównej zakładki MODUŁY OK przywraca wszystkie grupy.",
          "Wyszukiwarka przyjmuje cały lub fragment numeru seryjnego oraz nazwę typu. Sortowanie A–Z / Z–A zmienia kolejność numerów i kolumn. Licznik na dole pokazuje liczbę wyświetlonych sztuk.",
          "Najedź kursorem na numer seryjny na około sekundę, aby zobaczyć datę przyjęcia i trasę, o ile zostały zapisane w PZ. Podwójne kliknięcie komórki kopiuje numer seryjny do schowka.",
          "Gwiazdka przy numerze oznacza moduł dodany ręcznie. NIEPRZYPISANE oznacza moduły niedopasowane do katalogu."
        ]
      },
      {
        "title": "Dodawanie, edycja i usuwanie modułów",
        "items": [
          "Administrator JJ może kliknąć „+”, podać numer seryjny, typ i stan. Domyślny stan w tej zakładce to OK. Zapis ręczny nie tworzy dokumentu PZ.",
          "Kliknij ikonę ołówka przy numerze, aby zmienić numer seryjny, typ lub status. Przy edycji możesz dodać komentarz. Zmiana na NOK przenosi moduł do listy MODUŁY NOK.",
          "Usunięcie modułu wymaga potwierdzenia. Nie jest to wydanie WZ; usuwa moduł ze stanu magazynowego. Gdy moduł ma powiązane przyjęcie, opis korekty może zostać dopisany w PZ, bez zmiany pierwotnych pozycji dokumentu.",
          "System nie pozwala dodać drugiego modułu o istniejącym numerze seryjnym ani nadpisać nieaktualnych danych korekty. Po zapisie lista korzysta z wyniku zwróconego przez serwer."
        ]
      },
      {
        "title": "Eksport",
        "items": [
          "Kliknij „Eksport”, zaznacz OK, NOK lub oba stany, wybierz grupy, następnie typy i pobierz plik Excel (.xlsx). Każdy typ o dodatnim stanie ma własną kolumnę z ilością oraz numerami seryjnymi; przy wyborze obu stanów powstają dwa osobne arkusze.",
          "Zakres eksportu określasz w oknie eksportu; bieżące wyszukiwanie i filtr grupy na ekranie nie ograniczają automatycznie pliku."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Przełączanie załadowanych widoków modułów, filtrowanie, sortowanie, kopiowanie i eksport odbywają się lokalnie. Dodawanie, korekta i usuwanie wymagają zapisu do D1. Użyj synchronizacji, aby pobrać zmiany z innych urządzeń."
      }
    ]
  },
  "bellevilleStockNok": {
    "title": "Stany magazynowe — MODUŁY NOK — Belleville",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Lista numerów seryjnych modułów oznaczonych obecnie jako NOK w ewidencji Belleville. Jest to stan magazynowy, a nie lista zleceń naprawy. Ilości pochodzą z ewidencji D1 Belleville."
      },
      {
        "title": "Lista i wyszukiwanie",
        "items": [
          "Grupy i typy pochodzą z katalogu modułów. Nagłówek typu pokazuje całkowitą liczbę modułów NOK danego typu w wybranej grupie, także podczas wyszukiwania.",
          "Każdy numer seryjny to jeden moduł. Pusta komórka nie oznacza modułu. Grupa NIEPRZYPISANE zawiera numery bez dopasowania do katalogu.",
          "Wybierz grupę, aby zawęzić listę; ponowne kliknięcie MODUŁY NOK przywraca wszystkie grupy. Wyszukuj po numerze seryjnym lub typie; sortowanie A–Z / Z–A zmienia kolejność numerów i kolumn.",
          "Licznik na dole pokazuje liczbę wyświetlonych modułów NOK. Najedź na numer na około sekundę, aby zobaczyć zapisaną datę przyjęcia i trasę. Podwójne kliknięcie komórki kopiuje numer seryjny.",
          "Gwiazdka oznacza moduł dodany ręcznie."
        ]
      },
      {
        "title": "Dodawanie, korekta i usuwanie",
        "items": [
          "Administrator JJ może kliknąć „+” i ręcznie dodać moduł z numerem seryjnym, typem i statusem. Domyślny status w tym widoku to NOK. Zapis nie tworzy PZ.",
          "Ikona ołówka pozwala poprawić numer seryjny, typ lub stan oraz dopisać komentarz. Zmiana statusu na OK przenosi moduł do listy MODUŁY OK. Nie tworzy to osobnego raportu naprawy.",
          "Usunięcie wymaga potwierdzenia i usuwa moduł z stanu magazynowego, bez dokumentu WZ. Jeżeli moduł ma powiązane PZ, korekta może dopisać informację do przyjęcia; pierwotny wykaz pozycji PZ pozostaje bez zmian.",
          "Powtórzony numer seryjny i nieaktualna korekta są odrzucane. Po udanym zapisie serwer zwraca aktualne dane do wyświetlenia."
        ]
      },
      {
        "title": "Eksport",
        "items": [
          "Wybierz „Eksport”, zaznacz OK, NOK lub oba stany, wybierz grupy, następnie typy modułów i pobierz plik Excel (.xlsx). Każdy wybrany typ o dodatnim stanie ma własną kolumnę z ilością oraz numerami seryjnymi; przy wyborze obu stanów powstają dwa osobne arkusze.",
          "W oknie eksportu samodzielnie wybierasz zakres. Wyszukiwanie i wybrana na ekranie grupa nie ograniczają automatycznie pliku."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Filtrowanie, sortowanie, kopiowanie, eksport i przełączanie załadowanych widoków modułów są lokalne. Dodawanie, edycja i usuwanie zapisują dane w D1. Użyj synchronizacji, aby pobrać zmiany z innych urządzeń."
      }
    ]
  },
  "bellevilleStockParts": {
    "title": "Stany magazynowe — CZĘŚCI — Belleville",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Lista części z katalogu oraz ilości znajdujących się w ewidencji Belleville. Katalog jest wspólny dla magazynów francuskich; ilości pochodzą z ewidencji D1 Belleville."
      },
      {
        "title": "Tabela części",
        "items": [
          "Indeks SAP — indeks części w katalogu. Kreska oznacza brak uzupełnionego indeksu.",
          "Nazwa części — nazwa z katalogu lub pozycja zachowana w ewidencji bez aktualnego odpowiednika katalogowego.",
          "Stan — liczba sztuk. Zero oznacza brak sztuk w aktualnie wczytanej ewidencji. Kreska oznacza, że dane o stanie nie są dostępne, a nie zero sztuk.",
          "Wyszukuj według SAP lub nazwy. Przycisk A–Z / Z–A zmienia kolejność nazw części. Licznik na dole pokazuje liczbę widocznych pozycji, a nie sumę sztuk.",
          "Stany minimalne i ilości do zamówienia znajdują się w osobnej zakładce „Do zamówienia”. Ta lista nie służy do ręcznej zmiany ilości."
        ]
      },
      {
        "title": "Karta części",
        "items": [
          "Kliknij wiersz lub nazwę części, aby otworzyć jej kartę po prawej stronie. Pozycje występujące wyłącznie w ewidencji, bez odpowiednika katalogowego, nie mają takiej karty.",
          "Karta pokazuje nazwę, SAP, zdjęcie (jeśli dodano), aktualną ilość i identyfikator magazynowy. Kliknij zdjęcie, aby je powiększyć.",
          "W zależności od uprawnień przycisk „Dodaj do druku” zwiększa liczbę etykiet części w kolejce o jedną, maksymalnie do 20 sztuk. Wymagany jest indeks GPBS (identyfikator magazynowy). Etykiety można przygotować w zakładce „Drukowanie etykiet”."
        ]
      },
      {
        "title": "Dodawanie części do katalogu",
        "items": [
          "Kliknij „+ Dodaj część”. Najpierw upewnij się, że nie istnieje już taka pozycja w katalogu.",
          "Podaj nazwę części (najlepiej oryginalną nazwę InPost), opcjonalnie SAP oraz jedno zdjęcie do 20 MB w obsługiwanym formacie.",
          "Kliknij „Zapisz część”. Ta operacja dodaje część do wspólnego katalogu FR. Nie jest przyjęciem magazynowym i nie zwiększa liczby sztuk."
        ]
      },
      {
        "title": "Aktualizacja stanów i D1",
        "items": [
          "Ilości magazynowe wynikają z zapisanych przyjęć, wydań, zaopatrzenia ekip i inwentaryzacji części. Przeglądanie listy nie zmienia stanów.",
          "Wyszukiwanie i sortowanie pracują lokalnie. Otwarcie karty części może wymagać pobrania jej szczegółów i zdjęcia; dane katalogowe korzystają z pamięci podręcznej Office.",
          "Aby zobaczyć zmiany z innych urządzeń, użyj synchronizacji Office."
        ]
      }
    ]
  },
  "plRouteVehicles": {
    "title": "Stany samochodowe — Trasy — Polska",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Podgląd nadwyżek z tras i wydań WZ dla ekip. Wybierz ekipę, aby zobaczyć indeks GPBS, nazwę części i aktualną pozostałą ilość. Stan uwzględnia późniejsze przyjęcia od ekip w Tychach."
      },
      {
        "title": "Automatyczne rozliczenie stanu samochodowego",
        "items": [
          "Przy zwykłym przyjęciu PZ w Tychach wpisz w polu „Dostawca / Ekipa” dokładny symbol zarejestrowanej aktywnej ekipy PL, np. TEST. Numer rejestracyjny wpisuj w jego osobnym polu. System automatycznie rozpoznaje ekipę; nie ma dodatkowego pytania ani potwierdzenia.",
          "Jeżeli części z PZ znajdują się na stanie samochodowym tej ekipy, system odlicza przyjętą ilość, maksymalnie do dostępnego stanu tej samej części (według jednoznacznego indeksu). Dotyczy przyjęć OK i NOK. Pełna ilość z PZ zawsze trafia do odpowiedniego stanu Tychów. Nadwyżka i części nieobecne na samochodzie są zwykłą dostawą.",
          "Przykład: TEST ma 5 szt. osłony przyłącza. PZ na 3 szt. pozostawia 2 szt. na samochodzie. PZ na 8 szt. przy stanie 5 odlicza 5 szt., przyjmuje pełne 8 szt. i wykazuje 3 szt. jako zwykłą dostawę.",
          "Jeżeli dostawą jest InPost, wpisz „InPost” lub „InPost / TEST”, a nie sam symbol ekipy. Taki wpis, podobnie jak inny dostawca, nie pomniejsza stanu samochodowego. PZ bezpośrednio powiązane ze zwrotem konkretnej trasy również nie rozlicza samochodu.",
          "Rozliczenie dotyczy nowych PZ zapisanych po wprowadzeniu mechanizmu (v2.06) oraz wcześniejszych nadwyżek z tras i wydań WZ przypisanych ekipie. Starsze PZ nie są przeliczane wstecz. Brak jednoznacznego powiązania części lub czasu zakończenia trasy wyklucza automatyczne odliczenie. Ponowny zapis tej samej PZ nie odlicza ilości drugi raz."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Kolumna „Na samochodach” w bilansie sumuje pozostałości wszystkich ekip. Przełączanie ekip odbywa się lokalnie. Użyj przycisku Synchronizuj, aby pobrać nowe raporty i przyjęcia. Zakładka nie obejmuje wyposażenia ani zużycia serwisowego, transferów i inwentaryzacji samochodów."
      },
      {
        "title": "Obieg danych i kontrola",
        "items": [
          "Biuro tworzy trasę i przypisuje ekipę. Ekipa potwierdza odbiór, a po zakończeniu zgłasza zużycie oraz pozostałości z miejscem „Samochód”. Ilości z prawidłowo zakończonych tras są sumowane według symbolu ekipy i części.",
          "Wybierz ekipę, aby zobaczyć tylko jej pozostałości. Jeżeli wszystko zostało rozliczone, lista części jest pusta. Łączna suma wszystkich ekip trafia do bilansu.",
          "Późniejsze PZ od dokładnego symbolu ekipy rozlicza tylko wcześniejsze pozostałości. Nie zmienia pierwotnego raportu trasy. Nie można odliczyć więcej niż aktualna ilość; nie powstaje stan ujemny.",
          "Zakładka nie jest pełnym magazynem samochodowym: nie uwzględnia zużycia serwisowego, zaopatrzenia przez WZ, transferów ani inwentaryzacji samochodu. Pozostałe trzy widoki samochodowe są demonstracyjne."
        ]
      }
    ]
  },
  "tychyReceipts": {
    "title": "Przyjęcia (PZ) — Tychy",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Historia przyjęć części do magazynu Tychy. Dokumenty PZ pokazują rzeczywiście przyjęte ilości, w tym części OK i NOK. Przyjęcia zapisuje magazynier w aplikacji mobilnej."
      },
      {
        "title": "Automatyczne rozliczenie stanu samochodowego",
        "items": [
          "Przy zwykłym przyjęciu PZ w Tychach wpisz w polu „Dostawca / Ekipa” dokładny symbol zarejestrowanej aktywnej ekipy PL, np. TEST. Numer rejestracyjny wpisuj w jego osobnym polu. System automatycznie rozpoznaje ekipę; nie ma dodatkowego pytania ani potwierdzenia.",
          "Jeżeli części z PZ znajdują się na stanie samochodowym tej ekipy, system odlicza przyjętą ilość, maksymalnie do dostępnego stanu tej samej części (według jednoznacznego indeksu). Dotyczy przyjęć OK i NOK. Pełna ilość z PZ zawsze trafia do odpowiedniego stanu Tychów. Nadwyżka i części nieobecne na samochodzie są zwykłą dostawą.",
          "Przykład: TEST ma 5 szt. osłony przyłącza. PZ na 3 szt. pozostawia 2 szt. na samochodzie. PZ na 8 szt. przy stanie 5 odlicza 5 szt., przyjmuje pełne 8 szt. i wykazuje 3 szt. jako zwykłą dostawę.",
          "Jeżeli dostawą jest InPost, wpisz „InPost” lub „InPost / TEST”, a nie sam symbol ekipy. Taki wpis, podobnie jak inny dostawca, nie pomniejsza stanu samochodowego. PZ bezpośrednio powiązane ze zwrotem konkretnej trasy również nie rozlicza samochodu.",
          "Rozliczenie dotyczy nowych PZ zapisanych po wprowadzeniu mechanizmu (v2.06) oraz wcześniejszych nadwyżek z tras i wydań WZ przypisanych ekipie. Starsze PZ nie są przeliczane wstecz. Brak jednoznacznego powiązania części lub czasu zakończenia trasy wyklucza automatyczne odliczenie. Ponowny zapis tej samej PZ nie odlicza ilości drugi raz."
        ]
      },
      {
        "title": "Wpływ na bilans",
        "text": "Rozliczona ilość zmniejsza stan samochodowy i nie jest ponownie liczona jako nowa dostawa. Nadwyżka przyjęcia jest zwykłą dostawą. Cała PZ zwiększa stan Tychów. Po synchronizacji Office pokazuje aktualny bilans i pozostałości ekip."
      },
      {
        "title": "Obieg dokumentu PZ",
        "items": [
          "Przy zwykłej dostawie magazynier wybiera magazyn, wpisuje dostawcę lub ekipę, rejestrację i rzeczywiste ilości OK/NOK. Zatwierdzenie tworzy dokument i zwiększa stan odpowiedniej klasy części. Samo otwarcie lub wydruk PZ nie zmienia stanu.",
          "Jeżeli przyjmuje zwrot z konkretnej trasy, wybiera ją w mobilnym mechanizmie zwrotów. Przyjęcie jest powiązane z pozycjami trasy i może być częściowe. Dopiero całkowite przyjęcie zgłoszonego zwrotu zamyka tę część rozliczenia.",
          "Lista rozróżnia typ „Dostawa” i „Zwrot z trasy”. Zwykłe PZ od ekipy, które rozlicza samochód, nadal jest widoczne jako „Dostawa”; pomniejszenie auta oblicza się w bilansie."
        ]
      },
      {
        "title": "Przeglądanie PZ i komentarze",
        "items": [
          "W tabeli widoczna jest data, tydzień, numer trasy (jeśli powiązana), dostawca/ekipa, typ przyjęcia i magazynier. „Szczegóły” pokazują indeksy MG, nazwy, ilości, OK/NOK i komentarz magazyniera.",
          "Można dopisać komentarz do PZ z Office; zapisuje on autora i czas, nie zmienia pozycji przyjęcia. „Wydrukuj PZ” generuje dokument na podstawie zapisanych danych. Gdy w wizycie było również wydanie, dostępny jest link do WZ.",
          "W historii lub aktualnych trasach przy powiązanym przyjęciu „Zobacz PZ” otwiera konkretną PZ w Tychach."
        ]
      }
    ]
  },
  "plRouteBalance": {
    "title": "Trasy — Bilans części — Polska",
    "sections": [
      {
        "title": "Przeznaczenie bilansu",
        "text": "Bilans firmy pokazuje, ile sztuk konkretnej części firma pobrała z InPost, wykorzystała, zwróciła i nadal posiada. Magazyn Tychy pokazuje dokumenty i kontrolę stanu. Obie sekcje opisują te same części. Nie sumuj ich ze sobą."
      },
      {
        "title": "Automatyczne rozliczenie stanu samochodowego",
        "items": [
          "Przy zwykłym przyjęciu PZ w Tychach wpisz w polu „Dostawca / Ekipa” dokładny symbol zarejestrowanej aktywnej ekipy PL, np. TEST. Numer rejestracyjny wpisuj w jego osobnym polu. System automatycznie rozpoznaje ekipę; nie ma dodatkowego pytania ani potwierdzenia.",
          "Jeżeli części z PZ znajdują się na stanie samochodowym tej ekipy, system odlicza przyjętą ilość, maksymalnie do dostępnego stanu tej samej części (według jednoznacznego indeksu). Dotyczy przyjęć OK i NOK. Pełna ilość z PZ zawsze trafia do odpowiedniego stanu Tychów. Nadwyżka i części nieobecne na samochodzie są zwykłą dostawą.",
          "Przykład: TEST ma 5 szt. osłony przyłącza. PZ na 3 szt. pozostawia 2 szt. na samochodzie. PZ na 8 szt. przy stanie 5 odlicza 5 szt., przyjmuje pełne 8 szt. i wykazuje 3 szt. jako zwykłą dostawę.",
          "Jeżeli dostawą jest InPost, wpisz „InPost” lub „InPost / TEST”, a nie sam symbol ekipy. Taki wpis, podobnie jak inny dostawca, nie pomniejsza stanu samochodowego. PZ bezpośrednio powiązane ze zwrotem konkretnej trasy również nie rozlicza samochodu.",
          "Rozliczenie dotyczy nowych PZ zapisanych po wprowadzeniu mechanizmu (v2.06) oraz wcześniejszych nadwyżek z tras i wydań WZ przypisanych ekipie. Starsze PZ nie są przeliczane wstecz. Brak jednoznacznego powiązania części lub czasu zakończenia trasy wyklucza automatyczne odliczenie. Ponowny zapis tej samej PZ nie odlicza ilości drugi raz.",
          "„W trasach” i „Na samochodach” są osobnymi kolumnami. „Na samochodach” sumuje nadwyżki z tras i wydania WZ dla ekip po późniejszych zwrotach do Tychów. Rozliczona ilość zmniejsza tę kolumnę, nie zwiększa kolumny „Dostawy” i zwiększa stan oczekiwany Tychów. Tylko nadwyżka przyjęcia jest nową dostawą."
        ]
      },
      {
        "title": "Synchronizacja i archiwum",
        "text": "Szczegóły ekip znajdują się w Stany samochodowe → Trasy. Aby pobrać aktualne dane, użyj synchronizacji. Zapisane wcześniej archiwa bilansu pozostają bez zmian; brak kolumny z danymi samochodowymi w starym zapisie nie oznacza zera."
      },
      {
        "title": "Bilans firmy",
        "items": [
          "Indeks GPBS i nazwa identyfikują część. Kreska oznacza brak danych, np. brak powiązania indeksu z magazynem.",
          "Pobrano z InPost obejmuje wyłącznie potwierdzone odbiory ekip na trasach. Dostawy bezpośrednio do Tychów trafiają tylko do kolumny Dostawy PZ. Gdy biuro zweryfikuje ilość, obowiązuje wynik weryfikacji.",
          "Wykorzystano obejmuje potwierdzone zużycie na lokalizacjach. Po zamknięciu trasy obowiązuje jej rozliczenie końcowe. Częściowo użyty zestaw liczy się jako cały.",
          "Zwrot do InPost obejmuje zatwierdzone zwroty ekip i dokumenty WZ wystawione dla InPost.",
          "Pozostało w firmie to stan początkowy powiększony o odbiory ekip i dostawy PZ, pomniejszony o wykorzystanie i zwroty do InPost. Przesunięcia między Tychami a ekipami nie zmieniają wyniku. Ruchy uwzględnione w pierwszym spisie liczymy tylko raz. Bez spisu liczymy od zera. Starsze archiwa pokazują sumę stanów ewidencyjnych.",
          "W trasach to części odebrane i jeszcze nierozliczone, również te czekające na zatwierdzenie zwrotu. Liczba w nawiasie pokazuje osobno planowane odbiory. Nie wliczamy ich do zapasu.",
          "Na samochodach obejmuje nadwyżki z zakończonych tras i WZ dla ekip pomniejszone o zwroty do Tychów."
        ]
      },
      {
        "title": "Magazyn Tychy",
        "items": [
          "Stan początkowy pochodzi z pierwszej zatwierdzonej inwentaryzacji danej części w Tychach. Kreska oznacza, że nie ma jeszcze takiego spisu.",
          "Dostawy PZ obejmują dostawy zewnętrzne do Tychów, również od InPost. Zwroty od ekip są przesunięciami wewnętrznymi. W starszych archiwach nie dodawaj kolumny „InPost łącznie z PZ” do dostaw.",
          "Wydano z Tychów to suma WZ. Kolejne kolumny pokazują podział na wydania dla ekip, zwroty do InPost i ewentualne WZ do sprawdzenia. Przy tych ostatnich sprawdź odbiorcę, bo system nie przypisał części do auta ani do zwrotów InPost.",
          "Stan oczekiwany uwzględnia pierwszy spis OK i późniejsze ruchy magazynowe oraz osobne ruchy NOK. Przed pierwszym spisem wynika z zarejestrowanych ruchów.",
          "Tychy OK pokazuje części sprawne, a Tychy NOK części uszkodzone. Stan łączny OK sumuje sprawne części w Tychach, w trasach i na samochodach, w tym wydania oczekujące na przypisanie do ekipy. Różnica to Stan łączny OK minus Pozostało w firmie. W starszych archiwach obowiązuje wcześniejszy bilans Tychów. Wynik ujemny wskazuje niedobór, dodatni nadwyżkę."
        ]
      },
      {
        "title": "Wyjaśnianie i eksport",
        "items": [
          "Kliknij wartość różnicy, także zero, aby odtworzyć jej zmiany i otworzyć dostępne dokumenty. Data wskazuje ujawnienie różnicy w ewidencji. Przy rozbieżności przycisk „Wyjaśnij” pozwala przejść do ruchów konkretnej części w PZ/WZ i powiązanych tras. Nie jest to automatyczna korekta ilości.",
          "Bilans obejmuje ruchy od początku zapisanej ewidencji do dnia obliczenia, nie tylko bieżący tydzień. Wybór archiwum pokazuje niezmienny zapis miesięczny, jeżeli został utworzony. W trybie prezentacji administrator może zapisać próbny bilans miesiąca.",
          "Przycisk „Eksportuj” obejmuje cały bilans. W bieżącym bilansie przy indeksie wybierz „Raport”, aby zobaczyć trasy, lokalizacje, wykorzystanie, zwroty i dokumenty wybranej części. Zwroty czekające na weryfikację biura nie zwiększają zatwierdzonej sumy. Wybierz Excel lub w oknie drukowania „Zapisz jako PDF”."
        ]
      }
    ]
  },
  "plRoutesList": {
    "title": "Aktualne trasy — Polska",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Bieżąca kontrola dokumentów wydania części z InPost oraz ich obiegu między biurem, ekipą montażową i magazynem Tychy. Lista obejmuje trasy oczekujące na odbiór, wymagające weryfikacji, realizowane i zakończone, ale jeszcze nierozliczone."
      },
      {
        "title": "1. Dokumenty i wprowadzenie trasy przez biuro",
        "items": [
          "Biuro otrzymuje dokument wydania z InPost i dodaje trasę. Wprowadza numer, datę, symbol ekipy oraz wykaz części i ilości. Jeżeli dokument zawiera lokalizacje, można przygotować plan części według lokalizacji oraz zestawienie zbiorcze.",
          "Dane można wpisać ręcznie lub odczytać ze zdjęcia dokumentu przy pomocy AI. Przed zapisaniem porównaj odczyt ze zdjęciem, sprawdź nazwy, indeksy, ilości i przypisanie do lokalizacji. Nie traktuj OCR jako bezbłędnego źródła.",
          "Po zatwierdzeniu trasa trafia do D1; zdjęcie dokumentu, jeżeli dodano, jest zapisywane w R2. Jeżeli zapis zdjęcia nie powiedzie się po zapisaniu trasy, ponów samo dodawanie zdjęcia, a nie tworzenie trasy.",
          "Trasa oczekuje na potwierdzenie. Edycja danych i załącznika jest możliwa tylko przed potwierdzeniem jakiejkolwiek pozycji przez ekipę."
        ]
      },
      {
        "title": "2. Odbiór części przez ekipę",
        "items": [
          "Przypisana ekipa widzi trasę po zalogowaniu i pobraniu danych na telefonie. Nie jest to osobne potwierdzone powiadomienie push; trasa jest dostępna na liście w aplikacji mobilnej.",
          "Ekipa porównuje rzeczywiście odebrane części z dokumentem i potwierdza ilości każdej pozycji. Może dodać komentarz. Zgodne ilości dają status „Potwierdzony odbiór” bez dodatkowej ręcznej akceptacji biura.",
          "Przy różnicy system oznacza trasę „Do weryfikacji – niezgodność”. Biuro otwiera szczegóły, wyjaśnia różnice, wpisuje ostateczne ilości każdej niezgodnej pozycji i wymagany komentarz. Pierwotne ilości wydane, zgłoszone przez ekipę i zweryfikowane pozostają w historii.",
          "Przed raportem końcowym wszystkie pozycje muszą być potwierdzone, a rozbieżności zweryfikowane. Nie można zakończyć trasy przed datą jej wydania."
        ]
      },
      {
        "title": "3. Realizacja i raport końcowy",
        "items": [
          "Po montażu ekipa wskazuje zużyte i pozostałe części. Jeżeli zapisano plan lokalizacji, rozlicza zużycie według lokalizacji, a potem pozostałości całej trasy. Można uwzględnić część z trasy wykorzystaną w innej lokalizacji.",
          "Dla pozostałych części wybiera Magazyn Tychy, InPost lub Samochód. Suma wykorzystanych i pozostałych sztuk musi odpowiadać rzeczywiście potwierdzonej lub zweryfikowanej ilości. Zapisany raport nie jest kolejnym wydaniem magazynowym.",
          "Po zapisaniu raportu trasa może wymagać rozliczenia zwrotów. Zwrot do Tychów przyjmuje magazynier w aplikacji mobilnej jako zwrot konkretnej trasy, z podziałem OK/NOK; system tworzy powiązane PZ. Przy częściowym przyjęciu trasa nadal czeka na brakującą ilość.",
          "Zwrot do InPost lub pozostawienie na samochodzie zatwierdza biuro w szczegółach trasy. Po zakończeniu i pełnym rozliczeniu trasa znika z aktualnych i przechodzi do historii. Części zadeklarowane na samochodzie są ujmowane w jego ewidencji już po poprawnym raporcie końcowym; nie czekają na zatwierdzenie zwrotu przez biuro."
        ]
      },
      {
        "title": "4. Lista i szczegóły",
        "items": [
          "Tabela zawiera tydzień ISO, trasę, ekipę, datę, liczbę pozycji, status i autora. Nagłówki pozwalają sortować wczytane trasy lokalnie. Gwiazdka oznacza dane prezentacyjne.",
          "Szczegóły pokazują wydane, potwierdzone i ewentualnie zweryfikowane ilości, a po zakończeniu wykorzystane, zwrócone i miejsce zwrotu. Kreska oznacza brak danych, nie zero.",
          "Jeżeli dostępny jest plan lokalizacji, widoczne jest rozbicie wydania i zużycia według lokalizacji oraz suma całej trasy. Komentarze, historia edycji, weryfikacje i zatwierdzenia są widoczne zależnie od zapisanych danych. „Zobacz PZ” otwiera powiązany dokument.",
          "Eksport karty trasy do PDF/Excel zawiera zestawienie zbiorcze części; obecnie nie zawiera pełnego rozbicia zużycia według lokalizacji ani zdjęć dokumentów."
        ]
      },
      {
        "title": "Dane, uprawnienia i synchronizacja",
        "text": "Tworzenie i korekty tras są przeznaczone dla uprawnionych osób biura (administrator, kierownik, koordynator). Ekipa ma dostęp do własnych tras. Operacje zatwierdzane zapisują dane w D1; samo przeglądanie i sortowanie nie zmienia stanów. Aktualne dane pobieraj przy synchronizacji Office. Dane prezentacyjne nie są rzeczywistą ewidencją produkcyjną."
      }
    ]
  },
  "plRoutesHistory": {
    "title": "Historia tras — Polska",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Archiwum tras zakończonych i rozliczonych, przeznaczone do sprawdzania pobrań, zużycia, zwrotów, rozbieżności i historii pracy ekip."
      },
      {
        "title": "Kiedy trasa trafia do historii",
        "items": [
          "Standardowo ekipa musi zakończyć raport, wszystkie pozycje muszą być potwierdzone, rozbieżności wyjaśnione, a zgłoszone zwroty rozliczone w całości.",
          "Zwrot Tychy wymaga powiązanego przyjęcia PZ; InPost i pozostawienie na samochodzie wymagają zatwierdzenia zwrotu przez biuro. Brakująca ilość utrzymuje trasę w aktualnych.",
          "W kodzie istnieje wyjątek archiwalny dla tras z tygodnia 45 (2–8 listopada 2026), jeżeli nie mają oczekujących zwrotów. To wyjątek dla wcześniejszych danych, nie ogólna reguła."
        ]
      },
      {
        "title": "Przeglądanie i kontrola",
        "items": [
          "Trasy są pogrupowane według tygodnia ISO i roku. Rozwiń tydzień, następnie „Szczegóły”. Sprawdź ilości wydane, potwierdzone, po weryfikacji, wykorzystane, zwrócone i miejsce zwrotu.",
          "Jeżeli raport zawiera dane lokalizacji, można zobaczyć zużycie według lokalizacji obok sumy całej trasy. Kreska oznacza brak zapisanej informacji.",
          "Historia operacji i komentarzy pokazuje dostępne zapisy zmian, weryfikacji, zatwierdzeń oraz PZ z Tychów. „Zobacz PZ” przechodzi do konkretnego przyjęcia.",
          "Eksport PDF/Excel przedstawia zbiorczą kartę rozliczenia bez pełnego rozbicia zużycia na lokalizacje. Nie zmienia zapisanej trasy."
        ]
      },
      {
        "title": "Powiązanie ze stanami i bilansem",
        "text": "Historia zachowuje pierwotne rozliczenie trasy. Późniejsze zwykłe przyjęcie od ekipy może pomniejszyć jej stan samochodowy bez zmiany raportu historycznej trasy. Bilans bieżący uwzględnia ten ruch. Synchronizuj Office, aby zobaczyć aktualne dane."
      }
    ]
  },
  "tychyStockParts": {
    "title": "Stany magazynowe — Części — Tychy",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Bieżący stan części pełnowartościowych (OK) w magazynie Tychy. To stan magazynowy, a nie ilości pobrane na trasach ani pozostałości na samochodach."
      },
      {
        "title": "Tabela i karta części",
        "items": [
          "Tabela pokazuje indeks SAP, nazwę oraz stan. Zero oznacza ustalony brak sztuk; kreska oznacza nieustalony stan lub brak danych. Wyszukiwanie po SAP i nazwie oraz sortowanie odbywają się na wczytanych danych.",
          "Kliknij część, aby otworzyć kartę po prawej. Zobaczysz indeks GPBS/MG, zdjęcie, stan, ostatnią dostawę i inwentaryzację, jeżeli dane są dostępne. Zdjęcie można powiększyć.",
          "Przycisk drukowania etykiety przekazuje część do modułu etykiet. Puste pola dotyczące zamawiania lub minimum nie oznaczają skonfigurowanego automatycznego zamawiania."
        ]
      },
      {
        "title": "Skąd pochodzą ilości",
        "items": [
          "Stan rośnie po zatwierdzonych PZ OK, maleje po WZ OK, a zatwierdzona inwentaryzacja ustala rzeczywiście policzone ilości. NOK jest osobnym stanem.",
          "Części zadeklarowane do zwrotu z trasy nie zwiększają stanu Tychów do chwili rzeczywistego przyjęcia przez magazyniera. Przyjęcie od ekipy może równocześnie rozliczyć stan jej samochodu.",
          "Dodanie części do katalogu nie jest przyjęciem magazynowym. Używaj istniejących indeksów; różne nazwy bez powiązania katalogowego mogą prowadzić do osobnych pozycji."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Przeglądanie, sortowanie i wyszukiwanie nie zmieniają ewidencji. Karta części i zdjęcie mogą wymagać dodatkowego odczytu. Dane korzystają z pamięci podręcznej Office; po operacjach z innego urządzenia użyj Synchronizuj."
      }
    ]
  },
  "tychyStockNok": {
    "title": "Stany magazynowe — Części niekompletne — Tychy",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Oddzielna ewidencja części uszkodzonych lub niekompletnych (NOK). Nie jest to ewidencja poszczególnych brakujących podzespołów ani zleceń napraw."
      },
      {
        "title": "Jak działa stan NOK",
        "items": [
          "Magazynier przy przyjęciu lub zwrocie trasy określa, które ilości są OK i które NOK. Przyjęte NOK zwiększają odrębny stan, a nie stan części OK. Wydanie NOK obniża jego stan.",
          "Lista pokazuje indeks SAP, nazwę i stan NOK. Można wyszukiwać i sortować załadowane dane. Sama lista nie zmienia stanu ani statusu części.",
          "Bilans tras porównuje łączny stan Tychów OK + NOK. Późniejszy zwrot części z samochodu rozlicza ilość niezależnie od tego, czy przyjęto ją jako OK czy NOK."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Stan NOK pochodzi z D1. Przełączanie, wyszukiwanie i sortowanie nie zapisują operacji magazynowych. Użyj synchronizacji po nowych PZ lub WZ."
      }
    ]
  },
  "tychyIssues": {
    "title": "Wydania (WZ) — Tychy",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Historia rzeczywistych wydań części z magazynu Tychy. Nie należy mylić WZ Tychy z dokumentem wydania InPost, na podstawie którego biuro tworzy trasę."
      },
      {
        "title": "Obieg wydania",
        "items": [
          "Magazynier w aplikacji mobilnej podaje odbiorcę, rejestrację, części, ilości i status OK/NOK. Sprawdza podsumowanie i zatwierdza operację. System zapisuje dokument oraz zmiany stanów zbiorczo.",
          "Jeżeli w jednej wizycie wykonano PZ i WZ, system zachowuje oba kierunki ruchu; w szczegółach można przejść do powiązanego przyjęcia.",
          "Wydanie zmniejsza stan odpowiedniej klasy OK/NOK. W przypadku dopuszczonego i potwierdzonego wydania ponad dostępny stan dokument może wskazywać niedobór; nie należy traktować tego jako prawidłowego fizycznego zapasu."
        ]
      },
      {
        "title": "Przeglądanie dokumentów",
        "items": [
          "Lista zawiera datę, tydzień, odbiorcę i wydającego. Rozwiń pozycje, aby zobaczyć części, ilości oraz zapisany komentarz. Wyszukiwanie pozwala znaleźć dokumenty po danych odbiorcy lub części.",
          "„Wydrukuj WZ” przygotowuje dokument na podstawie zapisanych danych. Sam wydruk nie powoduje ponownego wydania.",
          "W bilansie ilości trafiają do kolumny „Wydano z Tychów” i zmniejszają oczekiwany stan magazynu. WZ dla rozpoznanej ekipy PL zwiększa stan jej samochodu. WZ dla InPost zwiększa zwroty do InPost."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Office służy do kontroli zapisanych wydań. Rzeczywiste ruchy wykonuje magazynier. Szczegóły pobierane są w razie potrzeby i korzystają z pamięci podręcznej; użyj Synchronizuj, aby pobrać nowe dokumenty."
      }
    ]
  },
  "tychyInventories": {
    "title": "Inwentaryzacje — Tychy",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Historia zatwierdzonych inwentaryzacji magazynowych oraz porównanie ilości przed liczeniem i po nim. Służy do kontroli rzeczywistego stanu i wykrywania rozbieżności."
      },
      {
        "title": "Obieg inwentaryzacji",
        "items": [
          "Magazynier rozpoczyna inwentaryzację w aplikacji mobilnej, wybiera lub skanuje części i wpisuje policzone ilości. Robocze dane nie są zatwierdzonym stanem magazynu.",
          "Po sprawdzeniu i zatwierdzeniu cała inwentaryzacja jest zapisywana zbiorczo. System zachowuje stan przed i po oraz aktualizuje ewidencję. W przypadku zmiany danych w trakcie operacji może wymagać ponownego sprawdzenia.",
          "Pierwsze ustalenie nieznanej ilości tworzy stan początkowy danej części. Kreska w polu „Przed” nie oznacza zera. Późniejsze korekty inwentaryzacyjne nie usuwają automatycznie rozbieżności w bilansie tras."
        ]
      },
      {
        "title": "Raport w Office",
        "items": [
          "Tabela zawiera datę, tydzień, osobę liczącą oraz liczbę pozycji. Wybierz „bilans”, aby zobaczyć indeks SAP, nazwę, stan przed, po i różnicę.",
          "Filtry Dodatnie (+) i Ujemne (−) pozwalają pokazać tylko wybrane odchylenia. Bez filtrów widoczna jest pełna załadowana lista raportu.",
          "To historia magazynu, nie inwentaryzacja samochodów. Nie modyfikuj stanów przez sam podgląd raportu."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Lista i rozwijane raporty pochodzą z D1. Filtrowanie wczytanych raportów jest lokalne. Nowe zatwierdzone inwentaryzacje pobierzesz po synchronizacji."
      }
    ]
  },
  "tychyLabels": {
    "title": "Druk etykiet — Tychy",
    "sections": [
      {
        "title": "Przeznaczenie zakładki",
        "text": "Przygotowanie etykiet części z kodem QR i indeksem GPBS/MG do oznaczania części lub miejsc magazynowych. Wydruk nie jest ruchem magazynowym."
      },
      {
        "title": "Wybór i przygotowanie",
        "items": [
          "Wybierz magazyn, wyszukaj po nazwie, GPBS/MG lub SAP. Lista pokazuje ostatnią zarejestrowaną datę wydruku. Część bez prawidłowego indeksu MG nie może zostać dodana do kolejki.",
          "Kliknij „Dodaj +”, ustaw liczbę kopii przyciskami +/− albo usuń pozycję z kolejki. Liczniki pokazują liczbę etykiet i kartek A4. Zmiana magazynu czyści kolejkę.",
          "Etykietę można również dodać z karty części w stanach magazynowych. Kolejka i wyszukiwanie działają lokalnie."
        ]
      },
      {
        "title": "Drukowanie",
        "items": [
          "Druk generuje maksymalnie 200 etykiet jednorazowo, po dwie na kartce A4 w orientacji pionowej. Przy nieparzystej liczbie ostatnie miejsce pozostaje puste.",
          "Sprawdź podgląd, kod QR i zdjęcie, jeśli dostępne. Ustaw A4 pionowo, właściwą skalę i wyłącz dodatkowe nagłówki i stopki przeglądarki.",
          "Po zamknięciu systemowego okna drukowania aplikacja zapisuje datę próby wydruku i odświeża listę. Przeglądarka nie potrafi potwierdzić, czy etykieta fizycznie wyszła z drukarki; anulowanie okna może również pozostawić datę próby."
        ]
      },
      {
        "title": "Dane i synchronizacja",
        "text": "Zapis daty wydruku trafia do D1, ale nie zmienia ilości magazynowych. Dostęp zależy od uprawnienia do etykiet i magazynu."
      }
    ]
  },
  "plVehicleDetail": {
    "title": "Stany samochodowe — Ekipy — Polska",
    "sections": [
      {
        "title": "Przeznaczenie i aktualny etap",
        "text": "Ten widok jest demonstracją docelowej ewidencji samochodów i wyposażenia. Nie pokazuje rzeczywistych stanów ekip z tras. Rzeczywiste pozostałości tras są w zakładce „Trasy”."
      },
      {
        "title": "Elementy podglądu",
        "items": [
          "Wybór ekipy i tablicy, częstotliwość oraz ostatnia inwentaryzacja, indeksy części, stan minimalny, bieżący stan i kolumny historii inwentaryzacji.",
          "Kliknij nagłówek inwentaryzacji, aby otworzyć przykładowy raport z ilościami, różnicami, ruchami i komentarzem, jeżeli są dostępne. Dane liczbowe są przykładowe; katalog może pochodzić z rzeczywistej listy części."
        ]
      },
      {
        "title": "Ograniczenia",
        "text": "Nie ma wdrożonej ewidencji wyposażenia serwisowego, rzeczywistych inwentaryzacji samochodowych ani automatycznego połączenia tego widoku z bilansem. Operacje demonstracyjne nie zapisują ruchów do D1. Zakres rozwoju zależy od dalszych ustaleń procesu."
      }
    ]
  },
  "plVehicleSummary": {
    "title": "Stany samochodowe — Zestawienie zbiorcze — Polska",
    "sections": [
      {
        "title": "Przeznaczenie i aktualny etap",
        "text": "Demonstracja przyszłego zestawienia wyposażenia wszystkich ekip, ułatwiająca porównanie stanów poszczególnych samochodów i sum części."
      },
      {
        "title": "Jak czytać podgląd",
        "items": [
          "Wiersze reprezentują części, kolumny ekipy, a suma zestawia przykładowe ilości. Katalog może korzystać z rzeczywistych nazw i indeksów, ale ilości są fikcyjne.",
          "Nie należy używać tego zestawienia do rozliczeń, zamówień ani decyzji o rzeczywistym zapasie. Rzeczywista łączna ilość pozostałości tras jest w kolumnie „Na samochodach” w bilansie."
        ]
      },
      {
        "title": "Ograniczenia",
        "text": "Widok nie tworzy ruchów ani stanów w D1 i nie jest źródłem bilansu. Docelowe zestawienie serwisowe pozostaje do ustalenia."
      }
    ]
  },
  "plVehicleTransfers": {
    "title": "Stany samochodowe — Transfery — Polska",
    "sections": [
      {
        "title": "Przeznaczenie i aktualny etap",
        "text": "Podgląd planowanego mechanizmu przekazywania części między ekipami. Wszystkie wyświetlane ruchy są fikcyjne."
      },
      {
        "title": "Docelowy obieg i demonstracja",
        "items": [
          "Lista pokazuje ekipę przekazującą, odbierającą, części, ilości, czas, autora i status transferu.",
          "Założenie docelowe: stan obu samochodów zmieni się dopiero po potwierdzeniu odbiorcy lub decyzji uprawnionej osoby. Przycisk zatwierdzenia w podglądzie zmienia tylko dane demonstracyjne w bieżącej sesji.",
          "Obecnie nie ma rzeczywistych transferów między samochodami, zapisów D1 ani wpływu tych transferów na bilans. Nie jest to mechanizm zwrotu pozostałości na Tychy."
        ]
      },
      {
        "title": "Powiązanie z pozostałościami tras",
        "text": "Rzeczywiste pozostałości można sprawdzić w „Trasy”. Zwykła PZ od konkretnej ekipy rozlicza samochód w tym widoku, a nie przez transfer demonstracyjny."
      }
    ]
  }
};
