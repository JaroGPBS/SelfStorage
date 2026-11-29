/* GPBS Storage — practical Office instructions.
   Each view has its own entry; update it whenever its workflow changes. */
window.GPBSOfficeHelp={
  carriers:{
    title:'Przewoźnicy — Belleville',
    sections:[
      {title:'Do czego służy ta zakładka?',text:'Tutaj znajduje się wspólna lista firm transportowych. Zapisane dane wykorzystujemy przy przygotowywaniu dokumentów CMR, aby nie wpisywać za każdym razem nazwy, adresu i pieczątki przewoźnika.'},
      {title:'Dodawanie i edycja',items:[
        'Kliknij „+ Dodaj przewoźnika”, wpisz nazwę i adres firmy, a następnie kliknij „Zapisz”.',
        'Aby poprawić dane, wybierz firmę z listy po lewej stronie, zmień potrzebne informacje i zapisz.',
        'Przycisk „Usuń przewoźnika” usuwa wybraną firmę po potwierdzeniu.'
      ]},
      {title:'Pieczątki',items:[
        'Do przewoźnika można przypisać pieczątkę w formacie PNG (maksymalnie 2 MB; najlepiej z przezroczystym tłem). Nie jest obowiązkowa.',
        'Po wybraniu pliku zobaczysz podgląd. Kliknij „Zapisz”, aby zachować pieczątkę.',
        'Aby zmienić pieczątkę, wybierz nowy plik. Aby ją usunąć, kliknij „Usuń pieczątkę”. W obu przypadkach zapisz zmiany.',
        'Po wybraniu przewoźnika przy przygotowywaniu CMR przypisana pieczątka jest automatycznie nanoszona na dokument.'
      ]},
      {title:'Uprawnienia',text:'Na koncie administratora JJ możesz dodawać, edytować i usuwać przewoźników oraz oglądać i zmieniać ich pieczątki. Pozostali użytkownicy z dostępem do Office Francja i bez roli administratora mogą korzystać z zapisanych danych, ale nie mają dostępu do podglądu ani edycji pieczątek.'}
    ]
  }
};
