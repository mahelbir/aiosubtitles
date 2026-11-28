import {Enum} from 'enum-plus';

export const CatalogService = Enum({
  KITSU: {value: 'kitsu', label: 'Kitsu'},
  CINEMETA: {value: 'cinemeta', label: 'Cinemeta'},
  ANIME_LISTS: {value: 'anime-lists', label: 'Anime lists'},
});
