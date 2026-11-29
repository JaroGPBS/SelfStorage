/* GPBS Storage — practical Office instructions.
   Each view has its own entry; update it whenever its workflow changes. */
window.GPBSOfficeHelp={
  carriers:{
    title:'Przewoźnicy — Belleville',
    sections:[
      {title:'Do czego służy ta zakładka?',text:'Tutaj znajduje się wspólna lista firm transportowych. Zapisane dane wykorzystujemy przy przygotowywaniu dokumentów CMR, aby nie wpisywać za każdym razem nazwy, adresu oraz danych tekstowych do pola 23 CMR.'},
      {title:'Dodawanie i edycja',items:[
        'Kliknij „+ Dodaj przewoźnika”, wpisz nazwę i adres firmy oraz opcjonalne dane do pola 23 CMR, a następnie kliknij „Zapisz”.',
        'Aby poprawić dane, wybierz firmę z listy po lewej stronie, zmień potrzebne informacje i zapisz.',
        'Przycisk „Usuń przewoźnika” usuwa wybraną firmę po potwierdzeniu.'
      ]},
      {title:'Dane do pola 23 CMR',items:[
        'W polu „Dane do pola 23 CMR (opcjonalnie)” wpisz lub wklej zwykły tekst zawierający dane identyfikacyjne przewoźnika, np. nazwę, adres i NIP. Możesz użyć kilku wierszy (maksymalnie 400 znaków).',
        'Kliknij „Zapisz”, aby zachować dane. Aby je zmienić lub usunąć, popraw albo wyczyść tekst i ponownie zapisz.',
        'W Wydaniach (WZ) otwórz CMR i wybierz przewoźnika. Nazwa i adres trafiają do pola 16, a osobny zapisany tekst do pola 23. Puste pole pozostawia miejsce na podpis bez dodatkowego tekstu.',
        'Tekst jest wyśrodkowany, a czcionka dopasowuje się do dostępnego miejsca. Jeśli treść jest za długa, skróć ją w katalogu przewoźników i otwórz ponownie CMR. Sprawdź podgląd przed wydrukiem.',
        'Nie używamy już obrazów pieczątek przewoźników. Kierowca składa odręczny podpis w pozostawionym miejscu. Zarchiwizowane, zablokowane dokumenty CMR pozostają bez zmian.'
      ]},
      {title:'Uprawnienia',text:'Na koncie administratora JJ możesz dodawać, edytować i usuwać przewoźników oraz zmieniać ich dane do pola 23 CMR. Pozostali uprawnieni użytkownicy Office Francja mogą korzystać z zapisanych danych, ale nie mogą ich edytować.'}
    ]
  },
  bellevilleLabels:{
    title:'Druk etykiet — Belleville',
    sections:[
      {title:'Do czego służy ta zakładka?',text:'Przygotowywanie i drukowanie etykiet modułów OK i NOK oraz części magazynowych. Po lewej wybierasz pozycje i ilości, a w podglądzie sprawdzasz wygląd etykiet przed wydrukiem. Wydruk sam w sobie nie zmienia stanów magazynowych.'},
      {title:'Moduły — kolejka wydruku',items:[
        'W zakładce „Moduły” wyświetlane są pozycje oczekujące na wydruk: data przyjęcia, typ, numer seryjny i status OK lub NOK.',
        'Zaznacz pojedyncze moduły lub użyj „Zaznacz wszystkie” i „Odznacz wszystkie”. Podgląd oraz liczba etykiet aktualizują się po zmianie wyboru.',
        'Aby ponownie wydrukować etykietę modułu, wpisz jego numer seryjny w wyszukiwarce wewnątrz zakładki Moduły. Wybierz „+ Dodaj do wydruku” przy znalezionej pozycji. Moduł będący już w kolejce ma oznaczenie „Na liście”.'
      ]},
      {title:'Wydruk modułów OK i NOK',items:[
        'NOK: „Drukuj etykiety” otwiera wydruk A4 poziomo, po cztery etykiety na stronie (układ 2 × 2). Etykieta zawiera logo, datę przyjęcia, numer trasy, typ, S/N, status NOK oraz QR z numerem seryjnym.',
        'OK: „Drukuj QR OK” otwiera oddzielny wydruk A4 pionowo. Etykiety zawierają QR i numer seryjny; trzy w rzędzie, maksymalnie 21 na stronie. Po każdej stronie etykiet generowana jest strona z liniami do taśmy dwustronnej. Podgląd pokazuje wyłącznie przód.',
        'Jeżeli wybrano moduły obu statusów, wykonaj oba wydruki. Ustaw odpowiednią orientację, format A4, skalę 100% oraz wyłącz nagłówki i stopki przeglądarki. Dla QR OK użyj druku dwustronnego, jeżeli chcesz uzyskać linie na odwrocie.'
      ]},
      {title:'Zatwierdzanie wydruku modułów',items:[
        'Po sprawdzeniu, że wszystkie wybrane etykiety rzeczywiście zostały wydrukowane, kliknij „Zatwierdź wydruk” i potwierdź komunikat. Zaznaczone pozycje znikną z kolejki oczekujących.',
        'Samo otwarcie okna drukowania nie zatwierdza etykiet. Jeśli druk został anulowany lub nie powiódł się, nie zatwierdzaj kolejki.',
        'Usunięcie pozycji z kolejki nie usuwa modułu z ewidencji. Ponowny wydruk jest dostępny przez wyszukiwanie S/N.'
      ]},
      {title:'Etykiety części',items:[
        'W zakładce „Etykiety części” znajduje się katalog części Belleville. W kolumnie „Do wydruku” podaj liczbę kopii dla wybranych części (od 0 do 20). Zero lub puste pole usuwa pozycję z kolejki. Enter zatwierdza ilość i przechodzi do następnego pola.',
        'Możesz również otworzyć szczegóły części w stanach magazynowych Belleville i użyć „Dodaj do druku”. Każde kliknięcie dodaje jedną kopię, maksymalnie 20.',
        'Do wydruku wymagany jest indeks GPBS. Etykieta zawiera nazwę, indeks, QR z indeksem, logo oraz zdjęcie, jeśli jest dostępne. Wydruk: A4 poziomo, cztery etykiety na stronie.',
        'Kliknij „Drukuj etykiety” po sprawdzeniu podglądu. Kolejka części nie jest automatycznie czyszczona po wydruku; zmień ilości, aby przygotować następny zestaw. Kolumna „Ostatni wydruk” nie prowadzi obecnie historii.'
      ]},
      {title:'Stan wdrożenia i zapis danych',text:'Katalog części jest rzeczywisty i odczytywany z danych Belleville lub wspólnego katalogu FR. Lista modułów korzysta obecnie z danych demonstracyjnych lub testowych, a nie z pełnej produkcyjnej ewidencji przyjęć. Kolejka demonstracyjna modułów jest zapisywana lokalnie w przeglądarce; w trybie testowym dodanie lub zatwierdzenie pozycji zapisuje status kolejki w danych testowych. Wybieranie etykiet, ustawianie ilości i podgląd nie zapisują stanów magazynowych. Kolejka części pozostaje w pamięci bieżącej sesji.'}
    ]
  },
  bellevilleOrders:{
    title:'Do zamówienia — Belleville',
    sections:[
      {title:'Do czego służy ta zakładka?',text:'Kontrola zapasów części Belleville i przygotowywanie zapotrzebowania dla biura. Możesz określić indywidualne minimum każdej części, sprawdzić, które pozycje wymagają uzupełnienia, i ręcznie przygotować listę ilości do zamówienia. Zakładka nie składa zamówienia u dostawcy ani nie zmienia stanów magazynowych.'},
      {title:'Kolumny i wyszukiwanie',items:[
        'Indeks SAP i Nazwa części — identyfikacja pozycji z katalogu.',
        'Stan aktualny — ilość części z wczytanych danych magazynowych; kreska oznacza brak danych o stanie. W aktualnym trybie testowym ilości pochodzą z testowej ewidencji Belleville.',
        'Minimum — indywidualny próg uzupełnienia zapasu, zapisany oddzielnie od stanów magazynowych.',
        'Status — automatyczna informacja na podstawie minimum i aktualnego stanu.',
        'Zamówić — ilość, którą samodzielnie wpisujesz do projektu zamówienia.',
        'Wyszukiwarka filtruje po indeksie SAP, nazwie lub tekście statusu. Filtrowanie nie usuwa już wpisanych ilości, a dokument obejmuje także wybrane pozycje niewidoczne pod aktualnym filtrem.'
      ]},
      {title:'Minimum i statusy',items:[
        'Wpisz minimum jako liczbę całkowitą od 0 do 99999. Enter lub opuszczenie zmienionego pola zatwierdza zapis w D1. Puste pole usuwa ustawione minimum; zero jest prawidłowym minimum, a nie pustą wartością.',
        'Do zamówienia (czerwony) — stan jest równy minimum lub niższy.',
        'Stan OK (zielony) — stan jest większy od minimum.',
        'Według potrzeb (niebieski) — minimum nie zostało ustawione.',
        'Brak danych o stanie (szary) — minimum jest ustawione, ale aktualna ilość nie jest dostępna.',
        'Minimum nie wylicza automatycznie ilości do zamówienia. Możesz zamówić również część ze statusem Stan OK lub Według potrzeb.'
      ]},
      {title:'Przygotowanie zamówienia',items:[
        'W kolumnie „Zamówić” wpisz potrzebne ilości (od 0 do 99999 sztuk). Zero lub puste pole usuwa pozycję z projektu. Uwzględniane są wyłącznie ilości większe od zera.',
        'Licznik „Do zamówienia” pokazuje liczbę wybranych pozycji, a nie sumę sztuk. Przyciski eksportu odblokowują się po wpisaniu co najmniej jednej dodatniej ilości; e-mail wymaga dodatkowego uprawnienia.',
        'Kopiuj zamówienie — kopiuje listę SAP, nazw i ilości do schowka. Jeżeli kopiowanie jest niedostępne, pojawia się pole tekstowe do ręcznego skopiowania.',
        'Generuj PDF — otwiera podgląd projektu zamówienia z logo GPBS, magazynem oraz tabelą SAP, nazw i ilości. Użyj funkcji drukowania i zapisu jako PDF.',
        'Generuj e-mail — na koncie administratora JJ otwiera przygotowanie wiadomości z PDF-em w załączniku. Uzupełnij odbiorcę, sprawdź temat i treść, zapisz wiadomość EML, a następnie otwórz i wyślij ją ręcznie w Outlooku. Sam przycisk nie wysyła poczty.'
      ]},
      {title:'Zapis danych, dostęp i aktualny tryb testowy',items:[
        'Katalog części i ustawienia minimów korzystają z D1. Aktualnie widoczne ilości w trybie testowym są pobierane z ewidencji testowej Belleville; nie należy traktować ich jako potwierdzonych stanów produkcyjnych.',
        'Minimum jest ustawieniem magazynu i części, zapisywanym w osobnej tabeli D1. Zmiana progu nie zmienia ilości w magazynie. Minima nie są wydzielone jako testowe.',
        'Edycja minimum wymaga uprawnień do części i rzeczywistego magazynu Belleville. Bez dostępnego magazynu system korzysta ze wspólnego katalogu FR i nie umożliwia edycji minimów. Pozycje wyłącznie testowe bez identyfikatora rzeczywistej części mogą nie pozwolić na zapis minimum.',
        'Ilości zamówienia, wyszukiwanie, licznik i przygotowanie dokumentu działają lokalnie. Projekt pozostaje w pamięci bieżącej sesji i jest zachowany przy ponownym wczytaniu katalogu w tym samym zakresie konta i magazynu, ale odświeżenie całej aplikacji usuwa projekt. Wygenerowanie dokumentu nie czyści ilości.',
        'Nie ma jeszcze historii zamówień ani automatycznego śledzenia realizacji. Zapis minimum to jedyny zapis ustawień z tej zakładki; przygotowanie zamówienia nie tworzy PZ ani WZ.'
      ]}
    ]
  },
  bellevilleSupply:{
    title:'Zaopatrzenie ekipy — Belleville',
    sections:[
      {title:'Do czego służy ta zakładka?',text:'Historia wizyt ekip w magazynie Belleville. Jedna wizyta ZE (np. ZE-0001) obejmuje zarówno zwroty części przez ekipę do magazynu, jak i wydanie części magazynowych ekipie. Nie trzeba szukać tych operacji w dwóch osobnych dokumentach. W Office ta zakładka służy do przeglądania, wyszukiwania i wydruku wizyt.'},
      {title:'Lista wizyt',items:[
        'Nr — numer dokumentu ZE. Ikona ołówka oznacza, że wizyta zawiera komentarz.',
        'Tydzień, Data i godzina — informacje o terminie wizyty.',
        'Ekipa — zespół, który zwrócił lub odebrał części.',
        'Przyjęto (zielony) i Wydano (niebieski) — liczba różnych pozycji z dodatnią ilością w danym kierunku, a nie liczba sztuk. Ta sama część może być przyjęta i wydana podczas jednej wizyty.',
        'Obsługiwał — pracownik magazynu obsługujący wizytę.',
        'Licznik w prawym górnym rogu pokazuje liczbę wizyt; przy aktywnym filtrze pokazuje liczbę wyników i wszystkich wczytanych wizyt.',
        'Wyszukiwarka obejmuje numer dokumentu, datę, ekipę, magazyniera, magazyn, SAP, nazwę części, komentarz oraz dane rozbieżności. Wynik wyszukiwania pokazuje całą pasującą wizytę.'
      ]},
      {title:'Szczegóły wizyty',items:[
        'Kliknij „Szczegóły”, aby rozwinąć listę części. „Zwiń” zamyka szczegóły; jednocześnie rozwinięta jest jedna wizyta.',
        'W tabeli szczegółów widać SAP, nazwę części, liczbę sztuk przyjętych i wydanych. Kreska (—) oznacza, że danej części nie przyjęto lub nie wydano podczas wizyty. Wiersz RAZEM sumuje sztuki osobno dla przyjęć i wydań.',
        'Komentarz z wizyty, jeżeli istnieje, znajduje się obok tabeli części. Nieprawidłowości są wyświetlane osobno, wraz z wyjaśnieniem i informacją o osobie, która je zapisała.'
      ]},
      {title:'Rozbieżności magazynowe',items:[
        'Jeżeli zapis wizyty zawiera nieprawidłowości, np. wydano więcej części, niż wynosił stan przed wydaniem, system pokazuje szczegóły rozbieżności.',
        'Administrator JJ może użyć „Wyjaśnij” w powiadomieniach i zapisać osobne wyjaśnienie. Wyjaśnienie nie zastępuje zwykłego komentarza ani nie zmienia ilości na dokumencie.',
        'Po zapisaniu wyjaśnienia powiadomienie o oczekującej rozbieżności znika, a treść pozostaje w szczegółach wizyty i na wydruku.'
      ]},
      {title:'Drukowanie dokumentu ZE',items:[
        'Przycisk „Drukuj” otwiera podgląd A4 w pionie. Dokument zawiera logo GPBS, numer ZE, magazyn, tydzień, datę, ekipę i pracownika obsługującego.',
        'Wydruk obejmuje wszystkie pozycje, ilości przyjęte i wydane, podsumowanie liczby pozycji, oddzielne nieprawidłowości oraz komentarz, jeśli występują.',
        'Na dole pozostaje miejsce na odręczne uwagi i podpisy magazyniera oraz przedstawiciela ekipy. W oknie drukowania można wydrukować dokument lub zapisać go jako PDF.',
        'Aktualne wydruki są oznaczone jako wzór i dane fikcyjne; nie są rzeczywistymi dokumentami magazynowymi.'
      ]},
      {title:'Dane testowe i synchronizacja',items:[
        'Aktualnie historia korzysta z wydzielonej ewidencji D1 TEST Belleville; przy braku dostępu do niej może pojawić się wizyta pokazowa. Nie jest to produkcyjna historia zaopatrzenia.',
        'Panel danych testowych umożliwia odświeżenie. Administrator JJ może również wyczyścić wszystkie dane testowe Belleville; to nie jest usunięcie tylko jednej wizyty. Dane rzeczywiste pozostają bez zmian.',
        'Wyszukiwanie, licznik, rozwijanie szczegółów i druk pracują na wczytanych danych lokalnie. Odczyt danych odbywa się przy wejściu do zakładki lub jej odświeżeniu; zapis wyjaśnienia jest odrębną operacją w D1 TEST.'
      ]}
    ]
  },
  bellevilleInventory:{
    title:'Inwentaryzacje — Belleville',
    sections:[
      {title:'Do czego służy ta zakładka?',text:'Tutaj możesz przeglądać historię zapisanych inwentaryzacji części i modułów w magazynie Belleville. Jest to podgląd wyników, a nie formularz do przeprowadzenia nowej inwentaryzacji. Najnowsze zapisy znajdują się na górze listy.'},
      {title:'Lista inwentaryzacji',items:[
        'Numer — identyfikator inwentaryzacji. W aktualnej ewidencji testowej numery części zaczynają się od INV-PART-TEST-, a modułów od INV-TEST-.',
        'Data i godzina — termin zapisania inwentaryzacji.',
        'Typ — Części lub Moduły, zależnie od zakresu inwentaryzacji.',
        'Wykonał — osoba, która wykonała i zapisała inwentaryzację.',
        'Pozycje — liczba części (wierszy z indeksami) lub modułów (wierszy z numerami seryjnymi) uwzględnionych w inwentaryzacji. W przypadku części nie jest to suma sztuk.',
        'Licznik na dole tabeli pokazuje liczbę inwentaryzacji pasujących do aktualnego wyszukiwania.'
      ]},
      {title:'Wyszukiwanie i szczegóły',items:[
        'Wyszukiwarka pozwala znaleźć inwentaryzację według numeru, daty, osoby wykonującej lub danych zapisanych pozycji, np. indeksu SAP, nazwy części, typu modułu lub numeru seryjnego.',
        'Kliknij „Szczegóły” przy wybranej inwentaryzacji, aby rozwinąć tabelę wyników. Kliknij „Zwiń”, aby ją zamknąć. Jednocześnie można rozwinąć jedną inwentaryzację.',
        'Jeżeli wyszukiwanie nie znajduje pasujących zapisów lub historia jest pusta, tabela pokazuje komunikat „Brak inwentaryzacji”. Wyczyść pole wyszukiwania, aby ponownie zobaczyć całą wczytaną historię.'
      ]},
      {title:'Inwentaryzacja części',items:[
        'Indeks SAP i Część — identyfikacja policzonej części.',
        'Przed — ilość zapisana w ewidencji przed inwentaryzacją.',
        'Policzono — ilość wpisana jako wynik liczenia.',
        'Różnica — ilość policzona minus ilość zapisana przed inwentaryzacją. Przykład: przed 10 szt., policzono 8 szt., różnica −2 szt.',
        'Wartość ujemna oznacza niedobór, dodatnia nadwyżkę, a zero zgodność policzonej ilości ze stanem zapisanym wcześniej.',
        'Zapis inwentaryzacji aktualizuje stan wskazanych części w ewidencji testowej. Samo otwarcie szczegółów nie zmienia stanów.'
      ]},
      {title:'Inwentaryzacja modułów',items:[
        'Tabela szczegółów pokazuje typ modułu, numer seryjny i stan OK lub NOK zapisany podczas inwentaryzacji.',
        'Jeden wiersz odpowiada jednemu modułowi. Jest to lista modułów uwzględnionych w danej inwentaryzacji, a nie aktualny stan magazynu na dzień przeglądania historii.',
        'Zapisana inwentaryzacja modułów zastępuje wcześniejszą listę modułów w ewidencji testowej Belleville. Otwarcie historii nie zmienia tej listy.',
        'Obecny widok szczegółów modułów nie pokazuje oddzielnego porównania modułów dodanych i brakujących.'
      ]},
      {title:'Dane testowe i synchronizacja',items:[
        'Historia w tej zakładce korzysta obecnie z wydzielonej ewidencji D1 TEST Belleville. Wyniki inwentaryzacji testowych nie zmieniają rzeczywistych stanów magazynowych.',
        'Przycisk „Odśwież” w panelu danych testowych ponownie pobiera dane. Możesz również użyć synchronizacji Office.',
        'Administrator JJ ma możliwość wyczyszczenia wszystkich danych testowych Belleville. Ta operacja usuwa nie tylko historię inwentaryzacji, lecz także pozostałe dane testowe magazynu. Wymaga potwierdzenia.',
        'Wyszukiwanie i rozwijanie szczegółów odbywają się lokalnie, na wcześniej pobranych danych, bez kolejnego odczytu D1. Przeglądanie historii nie zapisuje danych.'
      ]}
    ]
  }
};
