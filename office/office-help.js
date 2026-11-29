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
  }
};
