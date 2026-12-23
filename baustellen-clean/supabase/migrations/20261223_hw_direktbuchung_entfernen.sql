-- Alle Stunden aus der Handwerker-App laufen über die Freigabe in „Stunden-Anfragen“.
drop trigger hw_direkt_verbuchen on public.hw_zeiteintraege;
drop function public.hw_direkt_verbuchen();
