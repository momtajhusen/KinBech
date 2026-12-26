import { useAuth } from '../context/AuthContext';
import IndividualPostListingScreen from './IndividualPostListingScreen';
import ShopPostListingScreen from './ShopPostListingScreen';

export default function PostListingScreen({ navigation, route }) {
  const { user } = useAuth();

  if (user?.sellerTypePreference === 'shop') {
    return <ShopPostListingScreen navigation={navigation} route={route} />;
  }
  return <IndividualPostListingScreen navigation={navigation} />;
}
