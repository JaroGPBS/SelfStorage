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
  }
};
